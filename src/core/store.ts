import type { AppearanceChoice } from "./appearance";
import { AppError, errorDetail } from "./errors";
import type { ManualGame } from "./games/installed";
import type { EpisodeVersion } from "./history";
import { joinPath, type Io } from "./io";
import type { Language, LanguageChoice } from "./language";
import type { EpisodeText, StatusText } from "./prompts";
import type { ServiceConfig } from "./services";
import { parseDismissed, type DismissedThread } from "./threads";
import { parseTodos, type Todo } from "./todos";

export interface AppConfig extends LanguageChoice, AppearanceChoice, ServiceConfig {
  /** Default character per game. */
  lastCharacter: Record<string, string>;
  /** Claude Code model alias or id, for when Claude writes (see services.ts). */
  model: string;
  /** Per-game path overrides, e.g. { "skyrim-se": { backupRoot: "..." } }. */
  gameSettings: Record<string, Record<string, string>>;
  /** Games shown in the hub's first zone; absent before the hub existed (see activation.ts). */
  enabledGames?: string[];
  /** Supported games already shown as found on this PC, so a new one can be pointed out. */
  seenGames?: string[];
  /** Supported games deleted from the hub; they stay out of it until put back. */
  removedGames?: string[];
  /** Names of installed, unsupported games the user hid from the hub. */
  hiddenInstalledGames?: string[];
  /** Game folders the user added by hand, with the name they gave. */
  manualGames?: ManualGame[];
  /** The window's close button hides the app in the notification area instead of quitting. */
  closeToTray?: boolean;
  /** Windows notifications the user turned on or off (see notices.ts); absent: all on. */
  notifications?: Partial<Record<"started" | "done" | "failed", boolean>>;
  /**
   * Games whose chronicles write themselves, on opening and when the game closes; the
   * others are written on demand (see activation.ts). Absent: none.
   */
  autoUpdateGames?: string[];
}

export interface StoredEpisode extends EpisodeText {
  sourceHash: string;
  generatedAt: string;
  /** Language the text is written in; absent on texts from before the choice existed. */
  language?: Language;
  /** Model that wrote it; absent on texts from before it was recorded, and on the player's. */
  model?: string;
  /** PROMPT_VERSION its `sourceHash` was made with; absent on texts from before it was recorded. */
  promptVersion?: number;
  /**
   * The episode's text as the player last corrected it. It stays when the writing service
   * completes the episode afterwards: its facts hold for every later text.
   */
  correction?: EpisodeText;
  /** Ids of the deaths it was written with; absent when none. */
  deaths?: string[];
}

export interface StoredStatus extends StatusText {
  sourceHash: string;
  generatedAt: string;
  language?: Language;
  /** Ids of the dead characters it was written with; absent when none. */
  deaths?: string[];
}

/** Summary of a complete chapter (see chapters.ts), keyed by chapter number. */
export type StoredChapter = StoredEpisode;

export interface Chronicle {
  episodes: Record<string, StoredEpisode>;
  status?: StoredStatus;
  chapters?: Record<string, StoredChapter>;
  /** Earlier texts of each episode, newest first (see history.ts). */
  history?: Record<string, EpisodeVersion[]>;
}

/** Notes are kept apart from generated texts so regeneration never touches them. */
export type Notes = Record<string, string>;

const DEFAULT_CONFIG: AppConfig = { lastCharacter: {}, model: "sonnet", gameSettings: {} };

async function readJson<T>(io: Io, path: string, fallback: T): Promise<T> {
  const text = await io.readText(path);
  if (text === null) return fallback;
  try {
    const stored: unknown = JSON.parse(text);
    if (typeof stored !== "object" || stored === null || Array.isArray(stored)) throw new Error("an object is expected");
    return { ...fallback, ...stored };
  } catch (error) {
    throw new AppError({ code: "unreadableFile", path, detail: errorDetail(error) });
  }
}

const configPath = (io: Io) => joinPath(io.dataDir, "config.json");
const characterDir = (io: Io, gameId: string, characterId: string) =>
  joinPath(io.dataDir, gameId, characterId);

export const loadConfig = (io: Io) => readJson<AppConfig>(io, configPath(io), DEFAULT_CONFIG);
export const saveConfig = (io: Io, config: AppConfig) =>
  io.writeText(configPath(io), JSON.stringify(config, null, 2));

export const loadChronicle = (io: Io, gameId: string, characterId: string) =>
  readJson<Chronicle>(io, joinPath(characterDir(io, gameId, characterId), "chronicle.json"), {
    episodes: {},
  });
export const saveChronicle = (io: Io, gameId: string, characterId: string, chronicle: Chronicle) =>
  io.writeText(
    joinPath(characterDir(io, gameId, characterId), "chronicle.json"),
    JSON.stringify(chronicle, null, 2),
  );

export const loadNotes = (io: Io, gameId: string, characterId: string) =>
  readJson<Notes>(io, joinPath(characterDir(io, gameId, characterId), "notes.json"), {});
export const saveNotes = (io: Io, gameId: string, characterId: string, notes: Notes) =>
  io.writeText(
    joinPath(characterDir(io, gameId, characterId), "notes.json"),
    JSON.stringify(notes, null, 2),
  );

const todosPath = (io: Io, gameId: string, characterId: string) =>
  joinPath(characterDir(io, gameId, characterId), "todos.json");

/** A list the player makes, `{ items }`; empty without a file. */
async function readList<T>(io: Io, path: string, parse: (stored: unknown) => T[]): Promise<T[]> {
  if (!(await io.exists(path))) return [];
  // No list by default: a file without one is malformed, and saving over it would lose it.
  const stored = await readJson<{ items?: unknown }>(io, path, {});
  try {
    return parse(stored);
  } catch (error) {
    throw new AppError({ code: "unreadableFile", path, detail: errorDetail(error) });
  }
}

export const loadTodos = (io: Io, gameId: string, characterId: string): Promise<Todo[]> =>
  readList(io, todosPath(io, gameId, characterId), parseTodos);
export const saveTodos = (io: Io, gameId: string, characterId: string, todos: Todo[]) =>
  io.writeText(todosPath(io, gameId, characterId), JSON.stringify({ items: todos }, null, 2));

const dismissedPath = (io: Io, gameId: string, characterId: string) =>
  joinPath(characterDir(io, gameId, characterId), "dismissed.json");

/** Open threads the player removed from "Statut" (see threads.ts). */
export const loadDismissed = (io: Io, gameId: string, characterId: string): Promise<DismissedThread[]> =>
  readList(io, dismissedPath(io, gameId, characterId), parseDismissed);
export const saveDismissed = (io: Io, gameId: string, characterId: string, threads: DismissedThread[]) =>
  io.writeText(dismissedPath(io, gameId, characterId), JSON.stringify({ items: threads }, null, 2));

/** The last change asked of each list, by path. */
const dismissedChanges = new Map<string, Promise<unknown>>();

/**
 * Changes the stored list after the changes asked before it, and returns it: the player and
 * an update both write it, and neither may start from a list the other is changing.
 */
export function changeDismissed(
  io: Io,
  gameId: string,
  characterId: string,
  change: (list: DismissedThread[]) => DismissedThread[],
): Promise<DismissedThread[]> {
  const path = dismissedPath(io, gameId, characterId);
  const changed = (dismissedChanges.get(path) ?? Promise.resolve()).then(async () => {
    const list = await loadDismissed(io, gameId, characterId);
    const next = change(list);
    if (next !== list) await saveDismissed(io, gameId, characterId, next);
    return next;
  });
  dismissedChanges.set(path, changed.catch(() => {})); // told by the caller
  return changed;
}

/** The stored list once the changes already asked are in it. */
export const settledDismissed = (io: Io, gameId: string, characterId: string) =>
  changeDismissed(io, gameId, characterId, (list) => list);

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
