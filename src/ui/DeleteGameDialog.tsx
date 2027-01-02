import { useEffect, useRef, useState } from "react";
import type { Io } from "../core/io";
import { summarizeGameData, type GameDataSummary } from "../core/removal";
import type { GameModule } from "../core/types";
import { exportGameData } from "./GameDataTransfer";
import { errorText, formatSize } from "./i18n";
import { useI18n } from "./i18n/context";
import { Modal } from "./Modal";

interface Props {
  io: Io;
  /** The game to delete; null when the dialog is closed. */
  game: GameModule | null;
  onCancel: () => void;
  /** Deletes the game; the dialog stays open, with the error, if it fails. */
  onConfirm: (game: GameModule, withBackups: boolean) => Promise<void>;
}

/**
 * Confirmation before deleting a game: what goes to the recycle bin, the save copies as an
 * option, an export first. Focus starts on Annuler.
 */
export function DeleteGameDialog({ io, game, onCancel, onConfirm }: Props) {
  const { language, t } = useI18n();
  const [summary, setSummary] = useState<GameDataSummary | null>(null);
  const [withBackups, setWithBackups] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<"export" | "deletion" | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setSummary(null);
    setWithBackups(false);
    setMessage(null);
    setError(null);
    if (!game) return;
    let isCurrent = true;
    summarizeGameData(io, game).then(
      (s) => isCurrent && setSummary(s),
      (e: unknown) => isCurrent && setError(errorText(t, e)),
    );
    return () => {
      isCurrent = false;
    };
  }, [io, game, t]);

  const run = async (action: "export" | "deletion", task: () => Promise<void>) => {
    setWorking(action);
    setMessage(null);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setWorking(null);
    }
  };

  const exportFirst = () =>
    run("export", async () => {
      if (!game) return;
      const path = await exportGameData(io, game, t);
      if (path === "empty") setMessage(t.transfer.nothingToExport);
      else if (path) setMessage(t.transfer.exported(path));
    });

  const confirm = () =>
    run("deletion", async () => {
      if (game) await onConfirm(game, withBackups);
    });

  const isWorking = working !== null;
  const hasData = summary !== null && summary.characters > 0;
  const isConfirmLocked = isWorking || (!summary && !error);

  return (
    <Modal
      isOpen={game !== null}
      onClose={onCancel}
      titleId="delete-game-title"
      descriptionId="delete-game-description"
      initialFocus={cancel}
      isAlert
    >
      {game && (
        <>
          <h2 id="delete-game-title">{t.deleteGame.title(game.name)}</h2>
          <div id="delete-game-description">
            {!summary && !error && <p className="muted">{t.deleteGame.computing}</p>}
            {summary && (
              <p>
                {hasData ? t.deleteGame.summary(summary.characters, summary.notes, summary.tasks) : t.deleteGame.noData}
              </p>
            )}
            <p className="muted">{t.deleteGame.afterwards}</p>
          </div>
          {summary && summary.backupFolders.length > 0 && (
            <div className="field">
              <label>
                <input
                  type="checkbox"
                  checked={withBackups}
                  onChange={(e) => setWithBackups(e.target.checked)}
                  aria-describedby="delete-game-backups-help"
                />{" "}
                {t.deleteGame.withBackups(formatSize(summary.backupBytes, language))}
              </label>
              <span className="muted" id="delete-game-backups-help">{t.deleteGame.withBackupsHelp}</span>
            </div>
          )}
          <p role="status" className="status">{working === "deletion" ? t.deleteGame.working : message}</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            {/* aria-disabled rather than disabled: the button just pressed keeps the focus while it works. */}
            {hasData && (
              <button className="ghost" aria-disabled={isWorking} onClick={isWorking ? undefined : exportFirst}>
                {t.deleteGame.exportFirst}
              </button>
            )}
            <button className="danger" aria-disabled={isConfirmLocked} onClick={isConfirmLocked ? undefined : confirm}>
              {t.deleteGame.confirm}
            </button>
            <button ref={cancel} className="ghost" aria-disabled={isWorking} onClick={isWorking ? undefined : onCancel}>
              {t.common.cancel}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
