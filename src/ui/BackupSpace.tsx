import { useEffect, useRef, useState } from "react";
import { cleanUp, planBytes, planCleanUp, type CleanUpPlan, type CreateGame } from "../core/cleanup";
import type { Io } from "../core/io";
import type { Language } from "../core/language";
import { backupFiles, totalBytes } from "../core/removal";
import type { GameModule } from "../core/types";
import { ConfirmActions } from "./ConfirmActions";
import { errorText, formatSize } from "./i18n";
import { useI18n } from "./i18n/context";
import { Modal } from "./Modal";

interface Props {
  io: Io;
  game: GameModule;
  /** The same game anew, for each check of its copies. */
  createGame: CreateGame;
  writingLanguage: Language;
  /** What is running, an update, a copy, an import or a clean-up: the copies may change meanwhile. */
  busyReason: string | null;
  /** Called as copies start going to the recycle bin, then end: nothing else may use them meanwhile. */
  onCleaning: (isRunning: boolean) => void;
}

/** The space a game's save copies take, and the button that removes those its story does without. */
export function BackupSpace({ io, game, createGame, writingLanguage, busyReason, onCleaning }: Props) {
  const { language, t } = useI18n();
  const isBusy = busyReason !== null;
  const [copies, setCopies] = useState<Map<string, number> | null>(null);
  /** What the player is asked to agree to; null when the dialog is closed. */
  const [plan, setPlan] = useState<CleanUpPlan | null>(null);
  /** The copies changed between the question and the answer: it is asked again. */
  const [isAskedAgain, setIsAskedAgain] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  // Measured again each time what runs starts or ends: a copy adds files, a clean-up removes some.
  useEffect(() => {
    let isCurrent = true;
    backupFiles(io, game).then(
      (files) => isCurrent && setCopies(files),
      (e: unknown) => isCurrent && setError(errorText(t, e)),
    );
    return () => void (isCurrent = false);
  }, [io, game, t, isBusy]);

  const run = async (text: string, task: () => Promise<void>) => {
    setIsWorking(true);
    setMessage(text);
    setError(null);
    try {
      await task();
    } catch (e) {
      setMessage(null);
      setError(errorText(t, e));
    } finally {
      setIsWorking(false);
    }
  };

  /** Asks about a plan, or says why there is nothing to ask. */
  const show = (next: CleanUpPlan, isAgain: boolean) => {
    const canGo = next.files.size > 0;
    const nothing = game.unneededCopies ? t.backups.nothing : t.backups.allNeeded;
    setMessage(canGo ? null : next.isIncomplete ? t.backups.unchecked : nothing);
    setIsAskedAgain(isAgain);
    setPlan(canGo ? next : null);
  };

  const isLocked = isWorking || isBusy || !copies?.size;
  const look = () => {
    if (!isLocked) void run(t.backups.checking, async () => show(await planCleanUp(io, createGame, writingLanguage), false));
  };

  const confirm = () => {
    if (!plan || isBusy) return;
    setPlan(null);
    void run(t.backups.working, async () => {
      onCleaning(true);
      try {
        const next = await cleanUp(io, createGame, plan, writingLanguage);
        if (next) show(next, true);
        else setMessage(t.backups.done(plan.files.size, formatSize(planBytes(plan), language)));
      } finally {
        onCleaning(false);
      }
    });
  };

  return (
    <section className="card" aria-labelledby="backups-heading">
      <h2 id="backups-heading">{t.backups.title}</h2>
      {copies && <p>{copies.size > 0 ? t.backups.size(formatSize(totalBytes(copies), language)) : t.backups.none}</p>}
      <p className="muted" id="backups-help">{t.backups.help}</p>
      <div className="actions">
        {/* aria-disabled rather than disabled: the button keeps the focus while it works. */}
        <button className="ghost" aria-disabled={isLocked} aria-describedby="backups-help" onClick={look}>{t.backups.clean}</button>
      </div>
      <p role="status" className="status">{message ?? (isWorking ? null : busyReason)}</p>
      {error && <p className="error" role="alert">{error}</p>}

      <Modal
        isOpen={plan !== null}
        onClose={() => setPlan(null)}
        titleId="clean-up-title"
        descriptionId="clean-up-description"
        initialFocus={cancel}
        isAlert
      >
        {plan && (
          <>
            <h2 id="clean-up-title">{t.backups.confirmTitle(game.name)}</h2>
            <div id="clean-up-description">
              {isAskedAgain && <p>{t.backups.changed}</p>}
              <p>{t.backups.summary(plan.files.size, formatSize(planBytes(plan), language))}</p>
              <p>{t.backups.lost}</p>
              <p className="muted">{t.backups.recycleBin}</p>
              {plan.isIncomplete && <p className="muted">{t.backups.someUnchecked}</p>}
            </div>
            <ConfirmActions
              label={t.backups.confirm}
              isDanger
              busyReason={busyReason}
              onConfirm={confirm}
              onCancel={() => setPlan(null)}
              cancel={cancel}
            />
          </>
        )}
      </Modal>
    </section>
  );
}
