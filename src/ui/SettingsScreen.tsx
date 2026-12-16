import { useEffect, useRef, useState } from "react";
import {
  PALETTES,
  TEXT_SIZES,
  THEMES,
  ICON_SIZES,
  TILE_STYLES,
  type IconSize,
  type Palette,
  type TextSize,
  type Theme,
  type TileStyle,
} from "../core/appearance";
import type { Io } from "../core/io";
import { isLanguage, LANGUAGE_NAMES, LANGUAGES, type Language } from "../core/language";
import { noticeSettings } from "../core/notices";
import type { AppConfig } from "../core/store";
import {
  isUnencrypted,
  MIN_CONTEXT,
  outsideHost,
  outsideTarget,
  parseServerUrl,
  serverSettings,
  SERVICE_IDS,
  type ServerSettings as ServerConfig,
  type ServiceId,
} from "../core/services";
import { filterGroups, queryWords, type Matching } from "../core/search";
import { About, useComponentLicenses } from "./About";
import { ConnectionTest } from "./ConnectionTest";
import { Found, SearchWords } from "./Highlighted";
import { errorText, formatPercent } from "./i18n";
import { useI18n } from "./i18n/context";
import { Modal } from "./Modal";
import { NotificationSettings } from "./NotificationSettings";
import { SearchField } from "./SearchField";
import { ServerSettings } from "./ServerSettings";
import { MODEL_PRESETS, SETTINGS_PARTS as P, settingsSections } from "./settingsSections";
import { useHeightVariable } from "./useHeightVariable";

const CUSTOM = "custom";
/** A setting's texts are short: a word found inside another ("cle" in "Chronicle") would mislead. */
const MATCHING: Matching = "wordStart";
/** The button that opens the diagnostics; it gets the focus back when they close. */
export const OPEN_DIAGNOSTICS_ID = "open-diagnostics";

/** Brings a section to the top of the window and gives it the focus, so reading resumes there. */
function goToSection(id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  section.focus({ preventScroll: true });
  section.scrollIntoView({ block: "start" });
}

interface Props {
  io: Io;
  config: AppConfig;
  /** Languages in effect, shown as the current choice even when the config leaves them unset. */
  uiLanguage: Language;
  writingLanguage: Language;
  theme: Theme;
  palette: Palette;
  textSize: TextSize;
  tileStyle: TileStyle;
  iconSize: IconSize;
  /** Service chosen on the way here, instead of the one in use. */
  initialService?: ServiceId;
  /** Back from the diagnostics to put the service right: the search, which may hide it, is cleared. */
  isForModel: boolean;
  /** An update is running: the writing service is already at work. */
  isBusy: boolean;
  onSave: (config: AppConfig) => Promise<void>;
  onOpenDiagnostics: () => void;
  onClose: () => void;
}

interface LanguageSelectProps {
  id: string;
  value: Language;
  onChange: (language: Language) => void;
  describedBy?: string;
}

/** A language picker; each option is named in its own language and marked as such. */
function LanguageSelect({ id, value, onChange, describedBy }: LanguageSelectProps) {
  return (
    <select
      id={id}
      aria-describedby={describedBy}
      className="text-input"
      value={value}
      onChange={(e) => {
        if (isLanguage(e.target.value)) onChange(e.target.value);
      }}
    >
      {LANGUAGES.map((l) => (
        <option key={l} value={l} lang={l}>{LANGUAGE_NAMES[l]}</option>
      ))}
    </select>
  );
}

/** App-wide settings; each game's own settings live in GameSettingsScreen. */
export function SettingsScreen({
  io,
  config,
  uiLanguage: currentUi,
  writingLanguage: currentWriting,
  theme: currentTheme,
  palette: currentPalette,
  textSize: currentTextSize,
  tileStyle: currentTileStyle,
  iconSize: currentIconSize,
  initialService,
  isForModel,
  isBusy,
  onSave,
  onOpenDiagnostics,
  onClose,
}: Props) {
  const { language, t } = useI18n();
  const isPreset = MODEL_PRESETS.some((m) => m.value === config.model);
  const [modelChoice, setModelChoice] = useState(isPreset ? config.model : CUSTOM);
  const [customModel, setCustomModel] = useState(isPreset ? "" : config.model);
  const [service, setService] = useState<ServiceId>(initialService ?? config.service ?? "claude");
  const [servers, setServers] = useState(config.servers ?? {});
  /** Data would leave the PC: the config to save once the user agrees, and where the data goes. */
  const [pending, setPending] = useState<{ config: AppConfig; host: string; isUnencrypted: boolean } | null>(null);
  const cancelPending = useRef<HTMLButtonElement>(null);
  const [uiLanguage, setUiLanguage] = useState(currentUi);
  const [writingLanguage, setWritingLanguage] = useState(currentWriting);
  const [theme, setTheme] = useState(currentTheme);
  const [palette, setPalette] = useState(currentPalette);
  const [textSize, setTextSize] = useState(currentTextSize);
  const [tileStyle, setTileStyle] = useState(currentTileStyle);
  const [iconSize, setIconSize] = useState(currentIconSize);
  const [isCloseToTray, setIsCloseToTray] = useState(config.closeToTray === true);
  const [notices, setNotices] = useState(() => noticeSettings(config));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // Its height grows with an error message: the scroll padding follows it (styles.css).
  const actionsBar = useHeightVariable<HTMLDivElement>("--settings-actions-height");

  // Announce the new screen and start keyboard navigation from its top.
  useEffect(() => heading.current?.focus(), []);

  const model = modelChoice === CUSTOM ? customModel.trim() : modelChoice;

  // A search only hides: what is changed in a hidden setting stays, and is saved.
  const [query, setQuery] = useState("");
  const hasLicenses = useComponentLicenses(io);
  const [listedModels, setListedModels] = useState<string[]>([]);
  // Cleared while rendering, so the field is on screen when App gives it the focus.
  const [wasForModel, setWasForModel] = useState(isForModel);
  if (isForModel !== wasForModel) {
    setWasForModel(isForModel);
    if (isForModel) setQuery("");
  }
  const words = queryWords(query);
  const sections = settingsSections(t, {
    language,
    appVersion: io.appVersion ?? "?",
    hasLinks: io.openLink !== undefined,
    hasLicenses,
    hasKeyField: io.setServerKey !== undefined,
    listedModels,
  });
  const found = words.length > 0 ? filterGroups(sections, words, MATCHING) : null;
  const isShown = (id: string) => found === null || found.shown.has(id);
  const resultText =
    found === null ? "" : found.count > 0 ? t.search.count(found.count) : t.settings.searchNone(query.trim());

  const server = service === "claude" ? null : serverSettings({ servers }, service);

  const changeServer = (change: Partial<ServerConfig>) => {
    if (service === "claude") return;
    setServers((all) => ({ ...all, [service]: { ...serverSettings({ servers: all }, service), ...change } }));
  };

  const store = async (next: AppConfig) => {
    setIsSaving(true);
    try {
      await onSave(next);
    } catch (e) {
      setError(errorText(t, e));
      setIsSaving(false);
    }
  };

  /** A field to put right: the search, which may hide it, is cleared. */
  const refuse = (message: string) => {
    setQuery("");
    setError(message);
  };

  const save = () => {
    const next: AppConfig = {
      ...config,
      service,
      servers,
      uiLanguage,
      writingLanguage,
      theme,
      palette,
      textSize,
      tileStyle,
      iconSize,
      closeToTray: isCloseToTray,
      notifications: notices,
    };
    if (service === "claude" || !server) {
      if (!model) return refuse(t.settings.modelRequired);
      return store({ ...next, model });
    }
    const url = parseServerUrl(server.url);
    const serverModel = server.model.trim();
    if (!url) return refuse(t.service.urlInvalid);
    if (!serverModel) return refuse(t.settings.modelRequired);
    if (!(server.contextTokens >= MIN_CONTEXT)) return refuse(t.service.contextInvalid(MIN_CONTEXT));
    setError(null);
    const target = outsideTarget(url, serverModel);
    const saved: ServerConfig = {
      ...server,
      url,
      model: serverModel,
      confirmedFor: target ?? server.confirmedFor,
    };
    const withServer: AppConfig = { ...next, servers: { ...servers, [service]: saved } };
    if (target === null || target === server.confirmedFor) return store(withServer);
    setPending({ config: withServer, host: outsideHost(url), isUnencrypted: isUnencrypted(url) });
  };

  return (
    <section className="settings">
      <h1 ref={heading} tabIndex={-1}>{t.settings.title}</h1>

      <SearchField
        id="settings-search"
        label={t.settings.searchLabel}
        help={t.settings.searchHelp}
        query={query}
        onChange={setQuery}
        resultText={resultText}
      />

      <SearchWords.Provider value={{ words, matching: MATCHING }}>
        <div className="settings-layout">
          <nav className="card settings-nav" aria-labelledby="settings-nav-title" hidden={found?.count === 0}>
            <h2 id="settings-nav-title">{t.settings.quickAccess}</h2>
            <ul>
              {sections.map((section) => (
                <li key={section.id} hidden={!isShown(section.id)}>
                  <button className="link" onClick={() => goToSection(section.id)}>{section.title}</button>
                </li>
              ))}
            </ul>
          </nav>

          <div className="settings-main">
            {/* Read out by the search field; shown here for the eyes. */}
            {found && <p className="muted settings-results" aria-hidden="true">{resultText}</p>}

            <fieldset className="card" id={P.languages} tabIndex={-1} hidden={!isShown(P.languages)}>
              <legend><Found text={t.settings.languages} /></legend>
              <div className="field" hidden={!isShown(P.uiLanguage)}>
                <label htmlFor="ui-language"><Found text={t.settings.uiLanguage} /></label>
                <LanguageSelect id="ui-language" value={uiLanguage} onChange={setUiLanguage} />
              </div>
              <div className="field" hidden={!isShown(P.writingLanguage)}>
                <label htmlFor="writing-language"><Found text={t.settings.writingLanguage} /></label>
                <LanguageSelect
                  id="writing-language"
                  value={writingLanguage}
                  onChange={setWritingLanguage}
                  describedBy="writing-language-help"
                />
                <span className="muted" id="writing-language-help"><Found text={t.settings.writingLanguageHelp} /></span>
              </div>
            </fieldset>

            <fieldset className="card" id={P.appearance} tabIndex={-1} hidden={!isShown(P.appearance)}>
              <legend><Found text={t.settings.appearance} /></legend>
              <fieldset className="subgroup" hidden={!isShown(P.theme)}>
                <legend><Found text={t.settings.theme} /></legend>
                {THEMES.map((value) => (
                  <label key={value} className="choice">
                    <input type="radio" name="theme" checked={theme === value} onChange={() => setTheme(value)} />
                    <span><Found text={t.settings.themes[value]} /></span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="subgroup" hidden={!isShown(P.palette)}>
                <legend><Found text={t.settings.palette} /></legend>
                {PALETTES.map((value) => (
                  <label key={value} className="choice">
                    <input type="radio" name="palette" checked={palette === value} onChange={() => setPalette(value)} />
                    <span><Found text={t.settings.palettes[value]} /></span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="subgroup" aria-describedby="text-size-help" hidden={!isShown(P.textSize)}>
                <legend><Found text={t.settings.textSize} /></legend>
                <p className="muted" id="text-size-help"><Found text={t.settings.textSizeHelp} /></p>
                {TEXT_SIZES.map((value) => (
                  <label key={value} className="choice">
                    <input type="radio" name="text-size" checked={textSize === value} onChange={() => setTextSize(value)} />
                    <span>
                      <Found text={t.settings.textSizes[value]} />{" "}
                      <span className="muted">({formatPercent(value, language)})</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="subgroup" aria-describedby="tile-style-help" hidden={!isShown(P.tileStyle)}>
                <legend><Found text={t.settings.tileStyle} /></legend>
                <p className="muted" id="tile-style-help"><Found text={t.settings.tileStyleHelp} /></p>
                {TILE_STYLES.map((value) => (
                  <label key={value} className="choice">
                    <input type="radio" name="tile-style" checked={tileStyle === value} onChange={() => setTileStyle(value)} />
                    <span><Found text={t.settings.tileStyles[value]} /></span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="subgroup" aria-describedby="icon-size-help" hidden={!isShown(P.iconSize)}>
                <legend><Found text={t.settings.iconSize} /></legend>
                <p className="muted" id="icon-size-help"><Found text={t.settings.iconSizeHelp} /></p>
                {ICON_SIZES.map((value) => (
                  <label key={value} className="choice">
                    <input type="radio" name="icon-size" checked={iconSize === value} onChange={() => setIconSize(value)} />
                    <span><Found text={t.settings.iconSizeValue(value)} /></span>
                  </label>
                ))}
              </fieldset>
            </fieldset>

            <fieldset className="card" id={P.window} tabIndex={-1} hidden={!isShown(P.window)}>
              <legend><Found text={t.settings.window} /></legend>
              <div className="field" hidden={!isShown(P.closeToTray)}>
                <label>
                  <input
                    type="checkbox"
                    checked={isCloseToTray}
                    onChange={(e) => setIsCloseToTray(e.target.checked)}
                    aria-describedby="close-to-tray-help"
                  />{" "}
                  <Found text={t.settings.closeToTray} />
                </label>
                <span className="muted" id="close-to-tray-help"><Found text={t.settings.closeToTrayHelp} /></span>
              </div>
            </fieldset>

            <NotificationSettings
              id={P.notifications}
              io={io}
              value={notices}
              onChange={setNotices}
              isHidden={!isShown(P.notifications)}
            />

            <fieldset
              className="card"
              id={P.service}
              tabIndex={-1}
              aria-describedby="service-help"
              hidden={!isShown(P.service)}
            >
              <legend><Found text={t.service.title} /></legend>
              <p className="muted" id="service-help"><Found text={t.service.help} /></p>
              <div className="field">
                <label htmlFor="service"><Found text={t.service.label} /></label>
                <select
                  id="service"
                  className="text-input"
                  value={service}
                  onChange={(e) => {
                    const chosen = SERVICE_IDS.find((id) => id === e.target.value);
                    if (chosen) setService(chosen);
                    // The models of the previous server are no longer shown: no longer searched.
                    setListedModels([]);
                    setError(null);
                  }}
                >
                  {SERVICE_IDS.map((id) => <option key={id} value={id}>{t.service.names[id]}</option>)}
                </select>
              </div>
              {service !== "claude" && server ? (
                <ServerSettings
                  key={service}
                  io={io}
                  id={service}
                  settings={server}
                  isBusy={isBusy}
                  onChange={changeServer}
                  onModelsListed={setListedModels}
                />
              ) : (
                <>
                  <fieldset className="subgroup" aria-describedby="model-help">
                    <legend><Found text={t.settings.model} /></legend>
                    <p className="muted" id="model-help"><Found text={t.settings.modelHelp} /></p>
                    {MODEL_PRESETS.map((m) => (
                      <label key={m.value} className="choice">
                        <input
                          type="radio"
                          name="model"
                          checked={modelChoice === m.value}
                          onChange={() => setModelChoice(m.value)}
                        />
                        <span>
                          <strong><Found text={m.label} /></strong> <span className="muted"><Found text={m.help(t)} /></span>
                        </span>
                      </label>
                    ))}
                    <label className="choice">
                      <input
                        type="radio"
                        name="model"
                        checked={modelChoice === CUSTOM}
                        onChange={() => setModelChoice(CUSTOM)}
                      />
                      <span>
                        <strong><Found text={t.settings.modelOther} /></strong>{" "}
                        <span className="muted"><Found text={t.settings.modelOtherHelp} /></span>
                      </span>
                    </label>
                    {modelChoice === CUSTOM && (
                      <input
                        className="text-input"
                        value={customModel}
                        onChange={(e) => setCustomModel(e.target.value)}
                        placeholder="claude-…"
                        aria-label={t.settings.modelId}
                      />
                    )}
                  </fieldset>
                  <ConnectionTest io={io} writer={{ service: "claude", model }} isBusy={isBusy} />
                </>
              )}
            </fieldset>

            <Modal
              isOpen={pending !== null}
              onClose={() => setPending(null)}
              titleId="send-title"
              descriptionId="send-text"
              initialFocus={cancelPending}
              isAlert
            >
              <h2 id="send-title">{t.service.confirmTitle}</h2>
              <div id="send-text">
                <p>{pending && t.service.confirmText(pending.host)}</p>
                {pending?.isUnencrypted && <p className="error">{t.service.unencrypted}</p>}
              </div>
              <div className="actions">
                <button ref={cancelPending} className="ghost" onClick={() => setPending(null)}>{t.common.cancel}</button>
                <button
                  onClick={() => {
                    if (!pending) return;
                    setPending(null);
                    void store(pending.config);
                  }}
                >
                  {t.service.confirm}
                </button>
              </div>
            </Modal>

            <section
              className="card"
              id={P.diagnostics}
              tabIndex={-1}
              aria-labelledby="diagnostics-title"
              hidden={!isShown(P.diagnostics)}
            >
              <h2 id="diagnostics-title"><Found text={t.diagnostics.title} /></h2>
              <p className="muted" id="diagnostics-help"><Found text={t.diagnostics.settingsHelp} /></p>
              <button
                id={OPEN_DIAGNOSTICS_ID}
                className="ghost"
                aria-describedby="diagnostics-help"
                onClick={onOpenDiagnostics}
              >
                <Found text={t.diagnostics.open} />
              </button>
            </section>

            <About io={io} id={P.about} isHidden={!isShown(P.about)} hasLicenses={hasLicenses} />

            {/* Kept in view above the bottom menu: a section reached from the quick access is saved
                without scrolling down. */}
            <div ref={actionsBar} className="settings-actions">
              {error && <p className="error" role="alert">{error}</p>}
              <div className="actions">
                <button onClick={save} disabled={isSaving}>{t.common.save}</button>
                <button className="ghost" onClick={onClose} disabled={isSaving}>{t.common.cancel}</button>
              </div>
            </div>
          </div>
        </div>
      </SearchWords.Provider>
    </section>
  );
}
