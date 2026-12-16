import { ICON_SIZES, PALETTES, TEXT_SIZES, THEMES } from "../core/appearance";
import { LANGUAGE_NAMES, LANGUAGES, type Language } from "../core/language";
import { NOTICE_KINDS } from "../core/notices";
import type { SearchGroup, SearchItem } from "../core/search";
import { SERVICE_IDS } from "../core/services";
import { formatPercent, type Messages } from "./i18n";

/**
 * Ids of the settings screen's sections, which the quick access goes to, and of the
 * settings in them, which the search keeps or hides.
 */
export const SETTINGS_PARTS = {
  languages: "settings-languages",
  uiLanguage: "setting-ui-language",
  writingLanguage: "setting-writing-language",
  appearance: "settings-appearance",
  theme: "setting-theme",
  palette: "setting-palette",
  textSize: "setting-text-size",
  tileStyle: "setting-tile-style",
  iconSize: "setting-icon-size",
  window: "settings-window",
  closeToTray: "setting-close-to-tray",
  notifications: "settings-notifications",
  service: "settings-service",
  diagnostics: "settings-diagnostics",
  about: "settings-about",
} as const;

const P = SETTINGS_PARTS;

/** Claude's models offered by name; any other is typed by hand. */
export const MODEL_PRESETS: { value: string; label: string; help: (t: Messages) => string }[] = [
  { value: "sonnet", label: "Sonnet", help: (t) => t.settings.modelSonnet },
  { value: "opus", label: "Opus", help: (t) => t.settings.modelOpus },
  { value: "haiku", label: "Haiku", help: (t) => t.settings.modelHaiku },
];

/** What the screen shows besides its texts. */
export interface SettingsContext {
  language: Language;
  appVersion: string;
  /** Links leave the app ("À propos", Windows' notification settings): absent outside it. */
  hasLinks: boolean;
  /** The component licences file came with the app: "À propos" links to it. */
  hasLicenses: boolean;
  /** Windows' credential store is there: servers have an access key field. */
  hasKeyField: boolean;
  /** Models the server listed, offered as choices. */
  listedModels: string[];
}

/** A section of the settings screen, as its quick access and its search see it. */
export interface SettingsSection extends SearchGroup {
  title: string;
}

function section(id: string, title: string, items: SearchItem[], texts: string[] = []): SettingsSection {
  return { id, title, texts: [title, ...texts], items };
}

/**
 * The settings screen's sections, in order, each with its settings: title, help and
 * choices, in the interface language. The notifications, the writing service, the
 * diagnostics and "À propos" are searched as blocks: their switches share one help and a
 * test, their fields change with the service chosen, or they are not settings.
 */
export function settingsSections(t: Messages, context: SettingsContext): SettingsSection[] {
  const { language, appVersion, hasLinks, hasLicenses, hasKeyField, listedModels } = context;
  const s = t.settings;
  const only = (isShown: boolean, ...texts: string[]) => (isShown ? texts : []);
  const { componentLicenses, ...pages } = t.about.links;
  const languageNames = LANGUAGES.map((l) => LANGUAGE_NAMES[l]);
  return [
    section(P.languages, s.languages, [
      { id: P.uiLanguage, texts: [s.uiLanguage, ...languageNames] },
      { id: P.writingLanguage, texts: [s.writingLanguage, s.writingLanguageHelp, ...languageNames] },
    ]),
    section(P.appearance, s.appearance, [
      { id: P.theme, texts: [s.theme, ...THEMES.map((v) => s.themes[v])] },
      { id: P.palette, texts: [s.palette, ...PALETTES.map((v) => s.palettes[v])] },
      {
        id: P.textSize,
        texts: [s.textSize, s.textSizeHelp, ...TEXT_SIZES.flatMap((v) => [s.textSizes[v], formatPercent(v, language)])],
      },
      { id: P.tileStyle, texts: [s.tileStyle, s.tileStyleHelp, s.tileStyles.banner, s.tileStyles.table] },
      { id: P.iconSize, texts: [s.iconSize, s.iconSizeHelp, ...ICON_SIZES.map((v) => s.iconSizeValue(v))] },
    ]),
    section(P.window, s.window, [{ id: P.closeToTray, texts: [s.closeToTray, s.closeToTrayHelp] }]),
    section(P.notifications, s.notifications, [], [
      s.notificationsHelp,
      ...NOTICE_KINDS.map((kind) => s.noticeKinds[kind]),
      s.noticeTest,
      ...only(hasLinks, s.windowsNotifications),
    ]),
    section(P.service, t.service.title, [], [
      t.service.help,
      t.service.label,
      ...SERVICE_IDS.map((id) => t.service.names[id]),
      s.model,
      s.modelHelp,
      ...MODEL_PRESETS.flatMap((m) => [m.label, m.help(t)]),
      s.modelOther,
      s.modelOtherHelp,
      t.diagnostics.testConnection,
      t.service.url,
      t.service.urlHelp,
      t.service.model,
      ...listedModels,
      t.service.findModels,
      ...only(hasKeyField, t.service.key, t.service.keyHelp, t.service.saveKey),
      t.service.context,
      t.service.contextHelp,
    ]),
    section(P.diagnostics, t.diagnostics.title, [], [t.diagnostics.settingsHelp, t.diagnostics.open]),
    section(P.about, t.about.title, [], [
      t.about.version(appVersion),
      t.about.license,
      ...only(hasLinks, t.about.linksHelp, ...Object.values(pages)),
      ...only(hasLinks && hasLicenses, componentLicenses),
    ]),
  ];
}
