import { useRef, useState } from "react";
import type { Io } from "../core/io";
import {
  applyImport,
  exportGame,
  parseGameExport,
  planImport,
  serializeExport,
  type GameExport,
  type ImportMode,
  type ImportPlan,
} from "../core/transfer";
import type { GameModule } from "../core/types";
import { ConfirmActions } from "./ConfirmActions";
import { errorText, type Messages } from "./i18n";
import { useI18n } from "./i18n/context";
import { Modal } from "./Modal";

interface Props {
  io: Io;
  game: GameModule;
  /** What is running, an update, a clean-up or another import: it may use the data an import replaces. */
  busyReason: string | null;
  /** Called as an import starts, then ends: meanwhile nothing else may write the app's data. */
  onImporting: (isRunning: boolean) => void;
}

const MODES: ImportMode[] = ["replace", "merge", "skip"];

interface PendingImport {
  data: GameExport;
  plan: ImportPlan;
  /** Character names from the saves, by id; ids without saves are shown as they are. */
  names: Map<string, string>;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Exports a game's data through "Save as". Returns the path, null when cancelled, or
 * "empty" when the game has no data to export.
 */
export async function exportGameData(io: Io, game: GameModule, t: Messages): Promise<string | null | "empty"> {
  const data = await exportGame(io, game.id);
  if (Object.keys(data.characters).length === 0) return "empty";
  return (await io.saveJsonAs?.(`${t.transfer.fileName(game.name, today())}.json`, serializeExport(data))) ?? null;
}

/** Export and import of the app's data for one game (chronicles, notes, tasks). */
export function GameDataTransfer({ io, game, busyReason, onImporting }: Props) {
  const { t } = useI18n();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [mode, setMode] = useState<ImportMode>("merge");
  /** The selected mode gets focus when the dialog opens. */
  const firstMode = useRef<HTMLInputElement>(null);

  const run = async (task: () => Promise<void>) => {
    setIsWorking(true);
    setMessage(null);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setIsWorking(false);
    }
  };

  const exportData = () =>
    run(async () => {
      const path = await exportGameData(io, game, t);
      if (path === "empty") setMessage(t.transfer.nothingToExport);
      else if (path) setMessage(t.transfer.exported(path));
    });

  const pickFile = () =>
    run(async () => {
      const text = await io.openJsonFile?.();
      if (!text) return;
      const data = parseGameExport(text, game.id);
      const plan = await planImport(io, data);
      if (plan.added.length + plan.existing.length === 0) {
        setMessage(t.transfer.emptyFile);
        return;
      }
      const characters = await game.listCharacters(io).catch(() => []);
      setMode("merge");
      setPending({ data, plan, names: new Map(characters.map((c) => [c.id, c.name])) });
    });

  const confirmImport = () => {
    if (!pending || busyReason !== null) return;
    const { data } = pending;
    setPending(null);
    void run(async () => {
      onImporting(true);
      const report = await applyImport(io, data, mode, t.transfer.noteMarker).finally(() => onImporting(false));
      setMessage(t.transfer.imported(report.written.length, report.safetyCopy));
    });
  };

  const isImportLocked = isWorking || busyReason !== null;
  const nameOf = (id: string) => pending?.names.get(id) ?? id;

  return (
    <section className="card" aria-labelledby="transfer-heading">
      <h2 id="transfer-heading">{t.transfer.title}</h2>
      <p className="muted">{t.transfer.help}</p>
      <div className="actions">
        {/* aria-disabled rather than disabled: the button keeps the focus while it works. */}
        <button className="ghost" aria-disabled={isWorking} onClick={isWorking ? undefined : exportData}>{t.transfer.export}</button>
        <button className="ghost" aria-disabled={isImportLocked} onClick={isImportLocked ? undefined : pickFile}>{t.transfer.import}</button>
      </div>
      <p role="status" className="status">{message ?? (isWorking ? null : busyReason)}</p>
      {error && <p className="error" role="alert">{error}</p>}

      <Modal
        isOpen={pending !== null}
        onClose={() => setPending(null)}
        titleId="import-title"
        initialFocus={firstMode}
      >
        {pending && (
          <>
            <h2 id="import-title">{t.transfer.importTitle}</h2>
            {pending.plan.added.length > 0 && (
              <>
                <h3>{t.transfer.addedList(pending.plan.added.length)}</h3>
                <ul>{pending.plan.added.map((id) => <li key={id}>{nameOf(id)}</li>)}</ul>
              </>
            )}
            {pending.plan.existing.length > 0 && (
              <>
                <h3>{t.transfer.existingList(pending.plan.existing.length)}</h3>
                <ul>{pending.plan.existing.map((id) => <li key={id}>{nameOf(id)}</li>)}</ul>
                <fieldset className="import-modes">
                  <legend>{t.transfer.modeLegend}</legend>
                  {MODES.map((m) => (
                    <div key={m} className="field">
                      <label>
                        <input
                          ref={m === mode ? firstMode : undefined}
                          type="radio"
                          name="import-mode"
                          value={m}
                          checked={mode === m}
                          onChange={() => setMode(m)}
                          aria-describedby={`import-mode-${m}-help`}
                        />{" "}
                        {t.transfer.modes[m]}
                      </label>
                      <span className="muted" id={`import-mode-${m}-help`}>{t.transfer.modeHelp[m]}</span>
                    </div>
                  ))}
                </fieldset>
                <p className="muted">{t.transfer.safetyNote}</p>
              </>
            )}
            <ConfirmActions
              label={t.transfer.confirm}
              busyReason={busyReason}
              onConfirm={confirmImport}
              onCancel={() => setPending(null)}
            />
          </>
        )}
      </Modal>
    </section>
  );
}
