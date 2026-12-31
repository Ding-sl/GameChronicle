/**
 * Cleaning a game's save copies, on the player's request: those its story does without go to
 * the recycle bin. Never on trust: the game module names them (`unneededCopies`), and each
 * partie is then read with and without them, with and without the game's own saves. Were
 * anything to change, be copied again by the next backup, or fail to be read, its copies all
 * stay: what was not read is not known to be absent, nor to stay the same.
 */
import { loadView, type ChronicleView } from "./chronicle";
import { readOnlyIo } from "./diagnostics";
import type { Io } from "./io";
import type { Language } from "./language";
import { backupFiles, totalBytes } from "./removal";
import type { GameModule } from "./types";
import { warn, withWarnings } from "./warnings";

export interface CleanUpPlan {
  /** What goes to the recycle bin, by path, with its size; empty when nothing can. */
  files: Map<string, number>;
  /** Copies of a partie may be unneeded, but the check failed: they stay. */
  isIncomplete: boolean;
}

/** Left by a copy cut short: `<copy>.<process>-<nanoseconds>.tmp` (src-tauri/src/lib.rs). */
const LEFTOVER = /\.\d+-(\d+)\.tmp$/;
const LEFTOVER_AGE_MS = 24 * 3600 * 1000;
const NANOS_PER_MS = 1_000_000;

function isLeftover(path: string, nowMs: number): boolean {
  // The file keeps the date of the save it was copied from: only its name tells its age.
  const nanos = LEFTOVER.exec(path)?.[1];
  return nanos !== undefined && nowMs - Number(nanos) / NANOS_PER_MS > LEFTOVER_AGE_MS;
}

/** Windows' paths, whatever their case, slashes and end. */
const keyOf = (path: string) => path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

/** Writes nothing, but reads back what it was asked to write: the caches, made once for all the readings. */
function ioOfCheck(io: Io): Io {
  const written = new Map<string, string>();
  return {
    ...readOnlyIo(io),
    writeText: async (path, text) => void written.set(keyOf(path), text),
    readText: async (path) => written.get(keyOf(path)) ?? io.readText(path),
  };
}

/** The same files but for `files` and the folder `dir`, which do not exist. */
function ioWithout(io: Io, files: string[], dir?: string): Io {
  const hidden = new Set(files.map(keyOf));
  const hiddenDir = dir === undefined ? undefined : keyOf(dir);
  const isHidden = (path: string) => {
    const key = keyOf(path);
    return hidden.has(key) || (hiddenDir !== undefined && (key === hiddenDir || key.startsWith(`${hiddenDir}\\`)));
  };
  const refuseHidden = (path: string) => {
    if (isHidden(path)) throw new Error(`left out of this check: ${path}`);
  };
  return {
    ...io,
    async listDir(path) {
      refuseHidden(path);
      return (await io.listDir(path)).filter((e) => !isHidden(`${keyOf(path)}\\${e.name}`));
    },
    async readBytes(path, maxBytes, offset) {
      refuseHidden(path);
      return io.readBytes(path, maxBytes, offset);
    },
    readText: async (path) => (isHidden(path) ? null : io.readText(path)),
    exists: async (path) => !isHidden(path) && io.exists(path),
  };
}

/** All that the interface and the prompts take from a partie, but for its number of saves, which a clean-up lowers. */
function storyOf({ character, episodes, orphanNotes, isStatusOutdated }: ChronicleView): string {
  return JSON.stringify({
    character: { ...character, saveCount: undefined },
    episodes: episodes.map((ep) => ({ ...ep, saves: ep.saves.map((s) => s.file) })),
    orphanNotes,
    isStatusOutdated,
  });
}

/** Whether the partie reads the same without `files`; false too when part of it cannot be read. */
async function isStorySame(
  io: Io,
  game: GameModule,
  characterId: string,
  files: string[],
  liveSavesDir: string,
  language: Language,
): Promise<boolean> {
  for (const hiddenDir of [undefined, liveSavesDir]) {
    const before = await loadView(ioWithout(io, [], hiddenDir), game, characterId, language);
    // What was not read could not be seen to change.
    if (before.episodes.some((ep) => ep.isUnreadable)) return false;
    const after = await loadView(ioWithout(io, files, hiddenDir), game, characterId, language);
    if (storyOf(before) !== storyOf(after)) return false;
  }
  return true;
}

/** Whether the next backup would make one of `files` again. */
async function isCopiedAgain(io: Io, game: GameModule, characterId: string, files: string[]): Promise<boolean> {
  const removed = new Set(files.map(keyOf));
  let isAgain = false;
  const copyFile: Io["copyFile"] = async (_src, dst) => {
    if (removed.has(keyOf(dst))) isAgain = true;
    return false;
  };
  await game.backup({ ...ioWithout(io, files), copyFile }, characterId);
  return isAgain;
}

/** The copies a partie does without, checked. Fails when they cannot be, or when the check does. */
async function checkedCopies(
  io: Io,
  game: GameModule,
  characterId: string,
  copies: Map<string, number>,
  language: Language,
): Promise<string[]> {
  if (!game.unneededCopies) return [];
  const { files, liveSavesDir } = await game.unneededCopies(io, characterId);
  if (files.length === 0) return [];
  // Whatever a module says: only its copies, and none of the app's own files, all .json.
  const isCopy = (path: string) => copies.has(path) && !path.toLowerCase().endsWith(".json");
  if (!files.every(isCopy)) throw new Error("A file to clean up is not a save copy");
  // It may be on a drive that is not there, with the saves still in it.
  if (!(await io.exists(liveSavesDir))) throw new Error("The game's save folder is not found");
  if (!(await isStorySame(io, game, characterId, files, liveSavesDir, language))) {
    throw new Error("The story does not read the same without the copies to clean up");
  }
  if (await isCopiedAgain(io, game, characterId, files)) throw new Error("The next backup would copy them again");
  return files;
}

/**
 * What `check` gives; null when it fails, or when anything it read failed on the way. Modules and
 * the core carry on without such a failure and only call `warn()`. A cache is read again from the
 * saves: its own failure does not count.
 */
async function withoutFailure<T>(check: () => Promise<T>): Promise<T | null> {
  let hasFailed = false;
  try {
    const result = await withWarnings(({ area }) => void (hasFailed ||= area !== "cache"), check);
    return hasFailed ? null : result;
  } catch (error) {
    warn("saves", "Save copies not cleaned up", error);
    return null;
  }
}

/** What can go to the recycle bin without changing a story. Only reads; takes several readings of each partie. */
export async function planCleanUp(io: Io, game: GameModule, language: Language): Promise<CleanUpPlan> {
  const copies = await backupFiles(io, game);
  const now = Date.now();
  const paths = [...copies.keys()].filter((path) => isLeftover(path, now));
  let isIncomplete = false;
  const checkIo = ioOfCheck(io);
  if (game.unneededCopies && copies.size > 0) {
    for (const { id } of await game.listCharacters(checkIo)) {
      const files = await withoutFailure(() => checkedCopies(checkIo, game, id, copies, language));
      if (files) paths.push(...files);
      else isIncomplete = true;
    }
  }
  return { files: new Map(paths.map((path) => [path, copies.get(path) ?? 0])), isIncomplete };
}

/** All that the player is told of a plan, and agrees to. */
const toldOf = ({ files, isIncomplete }: CleanUpPlan) => JSON.stringify([[...files].sort(), isIncomplete]);

/**
 * Sends to the recycle bin what `agreed`, the plan the player saw, says, once checked again: a
 * game may have been played since. A plan that differs in anything, its files, their sizes or
 * what could not be checked, is returned instead, with nothing removed; null once it is done.
 */
export async function cleanUp(io: Io, game: GameModule, agreed: CleanUpPlan, language: Language): Promise<CleanUpPlan | null> {
  if (!io.moveToTrash) throw new Error("Cleaning up needs the app's recycle bin access");
  const plan = await planCleanUp(io, game, language);
  if (toldOf(plan) !== toldOf(agreed)) return plan;
  if (plan.files.size > 0) await io.moveToTrash([...plan.files.keys()]);
  return null;
}

export const planBytes = (plan: CleanUpPlan): number => totalBytes(plan.files);
