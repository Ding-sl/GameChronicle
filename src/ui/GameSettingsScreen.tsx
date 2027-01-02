import { useEffect, useRef, useState } from "react";
import type { CreateGame } from "../core/cleanup";
import { isSwitchOn, SWITCH_OFF, SWITCH_ON } from "../core/gameSettings";
import type { Io } from "../core/io";
import type { Language } from "../core/language";
import type { GameModule } from "../core/types";
import { BackupSpace } from "./BackupSpace";
import { GameDataTransfer } from "./GameDataTransfer";
import { errorText } from "./i18n";
import { useI18n } from "./i18n/context";
import { SettingsActions } from "./SettingsActions";

interface Props {
  io: Io;
  game: GameModule;
  /** The same game anew, for the check of its save copies. */
  createGame: CreateGame;
  writingLanguage: Language;
  /** This game's overrides from the config; empty or missing means the default. */
  values: Record<string, string>;
  /** Whether the game's chronicles write themselves, on opening and when the game closes. */
  isAutoUpdate: boolean;
  onSave: (values: Record<string, string>, isAutoUpdate: boolean) => Promise<void>;
  /**
   * An update is running: neither an import nor a clean-up meanwhile. Nor can the settings be saved: it
   * goes on with those it began with, and would still send what one of them now keeps on this PC.
   */
  isUpdating: boolean;
  /** The same for an import or a clean-up of the copies, which also need the settings to stay as they are. */
  isHeld: boolean;
  /** Called as an import of the game's data starts, then ends. */
  onImporting: (isRunning: boolean) => void;
  /** The same for save copies going to the recycle bin. */
  onCleaning: (isRunning: boolean) => void;
  onClose: () => void;
}

/** Settings that belong to one game (updates, options, folders), apart from the app-wide settings. */
export function GameSettingsScreen({ io, game, createGame, writingLanguage, values, isAutoUpdate, onSave, isUpdating, isHeld, onImporting, onCleaning, onClose }: Props) {
  const { language, t } = useI18n();
  const [draft, setDraft] = useState(values);
  const [isAutoUpdateDraft, setIsAutoUpdateDraft] = useState(isAutoUpdate);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const switches = game.settingFields.filter((field) => field.kind === "switch");
  const folders = game.settingFields.filter((field) => field.kind !== "switch");

  // Announce the new screen and start keyboard navigation from its top.
  useEffect(() => heading.current?.focus(), []);

  const heldReason = isHeld ? t.gameSettings.held : null;
  const busyReason = heldReason ?? (isUpdating ? t.diagnostics.busy : null);

  const save = async () => {
    setIsSaving(true);
    try {
      const trimmed = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()]));
      await onSave(trimmed, isAutoUpdateDraft);
    } catch (e) {
      setError(errorText(t, e));
      setIsSaving(false);
    }
  };

  return (
    <section className="settings">
      <h1 ref={heading} tabIndex={-1}>{t.gameSettings.title(game.name)}</h1>

      <fieldset className="card">
        <legend>{t.gameSettings.updates}</legend>
        <div className="field">
          <label>
            <input
              type="checkbox"
              checked={isAutoUpdateDraft}
              onChange={(e) => setIsAutoUpdateDraft(e.target.checked)}
              aria-describedby="auto-update-help"
            />{" "}
            {t.gameSettings.autoUpdate}
          </label>
          <span className="muted" id="auto-update-help">{t.gameSettings.autoUpdateHelp}</span>
        </div>
      </fieldset>

      {switches.length > 0 && (
        <div className="card">
          {switches.map((field) => {
            const helpId = `${game.id}-${field.key}-help`;
            return (
              <div key={field.key} className="field">
                <label>
                  <input
                    type="checkbox"
                    checked={isSwitchOn(draft[field.key], field.defaultValue)}
                    onChange={(e) => setDraft({ ...draft, [field.key]: e.target.checked ? SWITCH_ON : SWITCH_OFF })}
                    aria-describedby={helpId}
                  />{" "}
                  {field.label[language]}
                </label>
                <span className="muted" id={helpId}>{field.help[language]}</span>
              </div>
            );
          })}
        </div>
      )}

      <div className="card">
        <p className="muted">{t.gameSettings.intro}</p>
        {folders.map((field) => {
          const inputId = `${game.id}-${field.key}`;
          const defaultText = field.defaultDescription?.[language] ?? field.defaultValue;
          return (
            <div key={field.key} className="field">
              <label htmlFor={inputId}>{field.label[language]}</label>
              <input
                id={inputId}
                className="text-input"
                value={draft[field.key] ?? ""}
                onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })}
                placeholder={defaultText}
                aria-describedby={`${inputId}-help`}
                spellCheck={false}
              />
              <span className="muted" id={`${inputId}-help`}>
                {field.help[language]} {t.gameSettings.leaveEmpty(defaultText)}
              </span>
            </div>
          );
        })}
      </div>

      <BackupSpace io={io} game={game} createGame={createGame} writingLanguage={writingLanguage} busyReason={busyReason} onCleaning={onCleaning} />

      <GameDataTransfer io={io} game={game} busyReason={busyReason} onImporting={onImporting} />

      <SettingsActions
        error={error}
        isSaving={isSaving}
        lockedReason={heldReason}
        saveLockedReason={busyReason}
        onSave={save}
        onCancel={onClose}
      />
    </section>
  );
}
