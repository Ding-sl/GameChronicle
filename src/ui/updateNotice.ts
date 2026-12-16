import type { Progress } from "../core/chronicle";
import type { NoticeSettings } from "../core/notices";
import type { NoticeIo, NoticeProgress } from "../io/notifications";
import { errorText, type Messages } from "./i18n";
import { progressLabel } from "./progressLabel";

/** The party an update writes for; a click on its notification opens its chronicle. */
export interface NoticeTarget {
  gameId: string;
  gameName: string;
  characterId: string;
  partyName: string;
}

/** What an update tells its notification, from start to end. */
export interface UpdateNotice {
  progress(progress: Progress): void;
  failed(error: unknown): void;
  /** Stopped by the user: its notification goes away. */
  cancelled(): void;
  /** The window may have gone out of view: the start shows, with the latest progress. */
  refresh(): void;
}

interface Options {
  io: NoticeIo;
  settings: NoticeSettings;
  t: Messages;
  /** Names this update's notification: the end replaces the start. */
  tag: string;
  target: NoticeTarget;
  /** Whether the user sees the window: no notification then, the screen says it. */
  isInView: () => boolean;
  /** The update is over, whatever its notification became. */
  onEnd?: () => void;
}

/** The bar while the update works: the share of episodes written, or no measure. */
function barOf(progress: Progress, t: Messages): NoticeProgress {
  const value = progress.step === "episode" ? (progress.number - 1) / progress.total : null;
  return { value, status: progressLabel(progress, t) };
}

/** The line that ends the update; null when there is nothing new to tell. */
function endLine(progress: Progress & { step: "done" | "postponed" }, t: Messages): string | null {
  if (progress.step === "postponed") return null;
  if (progress.written > 0) return t.notices.done(progress.written);
  return progress.wroteStatus ? t.notices.statusDone : null;
}

/**
 * The Windows notification of one update, shown only while the window is out of view: it
 * starts with a progress bar, which the end replaces. Calls to Windows are chained, so a
 * late progress never lands after the end; a failure of theirs is only logged.
 */
export function createUpdateNotice({ io, settings, t, tag, target, isInView, onEnd }: Options): UpdateNotice {
  const title = t.notices.title(target.gameName, target.partyName);
  let isShown = false;
  let isEnded = false;
  /** The bar of the latest progress, for a start shown between two of them. */
  let lastBar: NoticeProgress | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const send = (call: () => Promise<void>) => {
    queue = queue.then(call).catch((e: unknown) => console.warn("Notification not sent", e));
  };
  const show = (body: string, progress?: NoticeProgress) => {
    isShown = true;
    send(() => io.show({ tag, title, body, progress }));
  };
  const hide = () => {
    if (!isShown) return;
    isShown = false;
    send(() => io.hide(tag));
  };
  /** Once ended, the notification is left as it is. */
  const end = (finish: () => void) => {
    if (isEnded) return;
    isEnded = true;
    onEnd?.();
    if (isInView()) return hide();
    finish();
  };
  const showStart = () => {
    if (lastBar && !isShown && settings.started && !isInView()) show(t.notices.started, lastBar);
  };

  return {
    progress(progress) {
      if (isEnded) return;
      if (progress.step === "done" || progress.step === "postponed") {
        return end(() => {
          const line = endLine(progress, t);
          if (!settings.done) return hide();
          if (line) return show(line);
          // Nothing new: the start's notification says so; without one, nothing is shown.
          if (isShown) show(progress.step === "postponed" ? t.notices.postponed : t.notices.upToDate);
        });
      }
      const bar = barOf(progress, t);
      lastBar = bar;
      if (isShown) return send(() => io.update(tag, bar));
      showStart();
    },
    failed(error) {
      end(() => (settings.failed ? show(t.notices.failed(errorText(t, error))) : hide()));
    },
    cancelled() {
      if (isEnded) return;
      isEnded = true;
      onEnd?.();
      hide();
    },
    refresh() {
      if (!isEnded) showStart();
    },
  };
}
