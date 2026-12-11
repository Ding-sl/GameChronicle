/**
 * Failures the app does without: a save it cannot read, names it cannot find. They never
 * stop a chronicle; the console keeps them, and the diagnostics screen collects them.
 */
export type WarningArea = "saves" | "dialogue" | "names" | "quests" | "progress" | "texts" | "cache";

export interface Warning {
  area: WarningArea;
  /** Technical English, without anything personal: it goes into the copied report. */
  message: string;
  /** What failed: a path or a save's name. Personal, shown on screen only. */
  subject?: string;
  error: unknown;
}

type Listener = (warning: Warning) => void;
const listeners = new Set<Listener>();

export function warn(area: WarningArea, message: string, error: unknown, subject?: string): void {
  console.warn(subject ? `${message}: ${subject}` : message, error);
  for (const listener of listeners) listener({ area, message, subject, error });
}

/** Runs `read` and hands every warning raised meanwhile to `onWarning`. */
export async function withWarnings<T>(onWarning: Listener, read: () => Promise<T>): Promise<T> {
  listeners.add(onWarning);
  try {
    return await read();
  } finally {
    listeners.delete(onWarning);
  }
}
