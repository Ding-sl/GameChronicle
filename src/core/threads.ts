/**
 * The open threads of "Statut" the player removed because they are done, not worth picking
 * up or wrong. Stored apart from the chronicle: an update reads them, to not give them
 * again, and only a full rewrite empties the list.
 */
import { LANGUAGES, type Language } from "./language";
import type { StoredStatus } from "./store";
import type { EpisodeSource } from "./timeline";

/** A thread as "Statut" shows it. */
export interface Thread {
  text: string;
  /** Language it is written in, which may no longer be that of "Statut". */
  language?: Language;
}

export interface DismissedThread extends Thread {
  dismissedAt: string;
  /** Removed by ticking off the task copied from it: reopening the task puts it back. */
  isByTask?: boolean;
  /** Set when it was put back, by the player or by a later session: it no longer counts as removed. */
  restoredAt?: string;
}

const isThread = (thread: Thread, text: string) => thread.text.trim() === text.trim();

export function dismissThread(
  list: DismissedThread[],
  { text, language }: Thread,
  isByTask = false,
  now = new Date(),
): DismissedThread[] {
  return [
    ...list.filter((d) => !isThread(d, text)),
    {
      text: text.trim(),
      ...(language ? { language } : {}),
      dismissedAt: now.toISOString(),
      ...(isByTask ? { isByTask } : {}),
    },
  ];
}

export function restoreThread(list: DismissedThread[], text: string, now = new Date()): DismissedThread[] {
  return list.map((d) => (isThread(d, text) ? { ...d, restoredAt: now.toISOString() } : d));
}

/** Those still removed, the latest first. */
export function dismissedThreads(list: DismissedThread[]): DismissedThread[] {
  return list.filter((d) => !d.restoredAt).sort((a, b) => b.dismissedAt.localeCompare(a.dismissedAt));
}

/** The entry of a thread that is still removed. */
export const findDismissed = (list: DismissedThread[], text: string) =>
  list.find((d) => !d.restoredAt && isThread(d, text));

/**
 * The threads "Statut" shows: those written, without the removed ones, then those put back
 * since it was written, which it no longer holds when it was rewritten in between.
 */
export function visibleThreads({ openThreads, generatedAt, language }: StoredStatus, list: DismissedThread[]): Thread[] {
  const written = openThreads.filter((text) => !findDismissed(list, text)).map((text) => ({ text: text.trim(), language }));
  const restored = list.filter(
    (d) => d.restoredAt && d.restoredAt > generatedAt && !written.some(({ text }) => isThread(d, text)),
  );
  return [...written, ...restored];
}

/**
 * Removed before the last session began: that session may have told of it again. The others
 * were removed knowing what it told.
 */
export const mayComeBack = (thread: DismissedThread, last: EpisodeSource | undefined) =>
  last !== undefined && Date.parse(thread.dismissedAt) < last.startRealMs;

/**
 * What "Statut" keeps of the threads just written: at most `max`, without the removed ones
 * the model gave all the same.
 */
export function keepThreads(
  written: string[],
  list: DismissedThread[],
  last: EpisodeSource | undefined,
  max: number,
): string[] {
  return written
    .filter((text) => {
      const removed = findDismissed(list, text);
      return !removed || mayComeBack(removed, last);
    })
    .slice(0, max);
}

/**
 * The list once these threads are back in "Statut"; the same one when none was removed. One
 * removed while "Statut" was being written stays removed.
 */
export const restoreThreads = (
  list: DismissedThread[],
  texts: string[],
  last: EpisodeSource | undefined,
  now: Date,
): DismissedThread[] =>
  texts.reduce((current, text) => {
    const removed = findDismissed(current, text);
    return removed && mayComeBack(removed, last) ? restoreThread(current, text, now) : current;
  }, list);

/** Both lists, by text; for one thread in two states, the latest change wins. */
export function mergeDismissed(current: DismissedThread[], imported: DismissedThread[]): DismissedThread[] {
  const changedAt = (d: DismissedThread) => d.restoredAt ?? d.dismissedAt;
  const merged = [...current];
  for (const thread of imported) {
    const i = merged.findIndex((d) => isThread(d, thread.text));
    if (i < 0) merged.push(thread);
    else if (changedAt(thread) > changedAt(merged[i])) merged[i] = thread;
  }
  return merged;
}

const isDismissedThread = (value: unknown): value is DismissedThread => {
  if (typeof value !== "object" || value === null) return false;
  const d = value as Record<string, unknown>;
  return (
    typeof d.text === "string" &&
    typeof d.dismissedAt === "string" &&
    (d.language === undefined || LANGUAGES.some((language) => language === d.language)) &&
    (d.isByTask === undefined || typeof d.isByTask === "boolean") &&
    (d.restoredAt === undefined || typeof d.restoredAt === "string")
  );
};

/** Validates the content of dismissed.json; throws rather than dropping an entry silently. */
export function parseDismissed(value: unknown): DismissedThread[] {
  const items = (value as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) throw new Error("list of removed threads missing");
  const invalid = items.findIndex((d) => !isDismissedThread(d));
  if (invalid >= 0) throw new Error(`removed thread ${invalid + 1} is malformed`);
  return items;
}
