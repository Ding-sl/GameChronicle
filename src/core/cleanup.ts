/**
 * Cleaning a game's save copies, on the player's request: those its story does without go to
 * the recycle bin. Never on trust: the game module names them (`unneededCopies`), and each
 * partie is then read with and without them, with and without the game's own saves. Were
 * anything to change, be copied again by the next backup, or fail to be read, its copies all
 * stay: what was not read is not known to be absent, nor to stay the same. Nothing in the game's
 * own folders goes, nor anything the recycle bin's guard does not know as a copy.
 */
import { loadView, type ChronicleView } from "./chronicle";
import { readOnlyIo } from "./diagnostics";
import { joinPath, type Io } from "./io";
import type { Language } from "./language";
import { backupFiles, gameFoldersOf, totalBytes } from "./removal";
import type { GameModule } from "./types";
import { warn, withWarnings } from "./warnings";

/**
 * Makes the game's module anew. A module keeps in memory what it read of a save: one already in
 * use would not see that a copy can no longer be read.
 */
export type CreateGame = () => GameModule;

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

/** Whether a path is `dir` or in it. */
function isInside(path: string, dir: string): boolean {
  const [key, dirKey] = [keyOf(path), keyOf(dir)];
  return key === dirKey || key.startsWith(`${dirKey}\\`);
}

/** Those of `paths` that are save copies, and in none of the game's own folders, whatever they are named. */
async function copiesAmong(io: Io, paths: string[], gameFolders: Record<string, string>): Promise<string[]> {
  if (!io.removableCopies) throw new Error("Cleaning up needs the app's recycle bin access");
  const others = paths.filter((path) => !Object.values(gameFolders).some((dir) => isInside(path, dir)));
  return others.length > 0 ? io.removableCopies(others, gameFolders) : [];
}

/**
 * Writes nothing, but reads back what it was asked to write. The caches on disk are left out: one
 * may hold what was read of a copy that no longer can be. They are made again, for this check only.
 */
function ioOfCheck(io: Io): Io {
  const written = new Map<string, string>();
  const caches = joinPath(io.dataDir, "cache");
  return {
    ...readOnlyIo(io),
    writeText: async (path, text) => void written.set(keyOf(path), text),
    readText: async (path) => written.get(keyOf(path)) ?? (isInside(path, caches) ? null : io.readText(path)),
  };
}

/** A reader of the saves, and the files it may read: what one has read, the others do not know. */
interface Reader {
  io: Io;
  game: GameModule;
}

const newReader = (io: Io, createGame: CreateGame): Reader => ({ io: ioOfCheck(io), game: createGame() });

/** What the check of every partie shares. */
interface Check {
  /** Reads the saves as they are. */
  reader: Reader;
  /** Reads them without the game's own, whose content would stand in for that of a damaged copy. */
  copiesReader: Reader;
  copies: Map<string, number>;
  gameFolders: Record<string, string>;
  language: Language;
}

/** The same files but for `files` and the folder `dir`, which do not exist. */
function ioWithout(io: Io, files: string[], dir?: string): Io {
  const hidden = new Set(files.map(keyOf));
  const isHidden = (path: string) => hidden.has(keyOf(path)) || (dir !== undefined && isInside(path, dir));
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

/** Lets the window draw and answer the keyboard: a long playthrough takes a while to read. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve));

/** Whether the partie reads the same without `files`; false too when part of it cannot be read. */
async function isStorySame(
  { reader, copiesReader, language }: Check,
  characterId: string,
  files: string[],
  liveSavesDir: string,
): Promise<boolean> {
  for (const [{ io, game }, hiddenDir] of [[reader, undefined], [copiesReader, liveSavesDir]] as const) {
    const read = async (hiddenFiles: string[]) => {
      await nextTask();
      return loadView(ioWithout(io, hiddenFiles, hiddenDir), game, characterId, language);
    };
    const before = await read([]);
    // What was not read could not be seen to change.
    if (before.episodes.some((ep) => ep.isUnreadable)) return false;
    const after = await read(files);
    if (storyOf(before) !== storyOf(after)) return false;
  }
  return true;
}

/** Whether the next backup would make one of `files` again. */
async function isCopiedAgain({ io, game }: Reader, characterId: string, files: string[]): Promise<boolean> {
  const removed = new Set(files.map(keyOf));
  let isAgain = false;
  // Says it is done, as when copying works: a backup may stop at the first file it cannot copy.
  const copyFile: Io["copyFile"] = async (_src, dst) => {
    if (removed.has(keyOf(dst))) isAgain = true;
    return true;
  };
  await game.backup({ ...ioWithout(io, files), copyFile }, characterId);
  return isAgain;
}

/** The copies a partie does without, checked. Fails when they cannot be, or when the check does. */
async function checkedCopies(check: Check, characterId: string): Promise<string[]> {
  const { reader, copies, gameFolders, language } = check;
  const { io, game } = reader;
  if (!game.unneededCopies) return [];
  const { files, liveSavesDir } = await game.unneededCopies(io, characterId, language);
  if (files.length === 0) return [];
  if (!Object.values(gameFolders).some((dir) => isInside(liveSavesDir, dir))) throw new Error("The game's save folder is not one of its folders");
  // Whatever a module says: only its copies.
  const known = await copiesAmong(io, files.filter((path) => copies.has(path)), gameFolders);
  if (known.length < files.length) throw new Error("A file to clean up is not a save copy");
  // It may be on a drive that is not there, with the saves still in it.
  if (!(await io.exists(liveSavesDir))) throw new Error("The game's save folder is not found");
  if (!(await isStorySame(check, characterId, files, liveSavesDir))) {
    throw new Error("The story does not read the same without the copies to clean up");
  }
  if (await isCopiedAgain(reader, characterId, files)) throw new Error("The next backup would copy them again");
  return files;
}

/**
 * What `check` gives, null when it fails; `isWhole` is false then, or when anything it read failed
 * on the way. Modules and the core carry on without such a failure and only call `warn()`. A cache
 * is read again from the saves: its own failure does not count.
 */
async function watched<T>(check: () => Promise<T>): Promise<{ result: T | null; isWhole: boolean }> {
  let isWhole = true;
  try {
    const result = await withWarnings(({ area }) => void (isWhole &&= area === "cache"), check);
    return { result, isWhole };
  } catch (error) {
    warn("saves", "Save copies not cleaned up", error);
    return { result: null, isWhole: false };
  }
}

/**
 * What can go to the recycle bin without changing a story. Only reads; takes several readings of
 * each partie. `language`: of the chronicles.
 */
export async function planCleanUp(io: Io, createGame: CreateGame, language: Language): Promise<CleanUpPlan> {
  const reader = newReader(io, createGame);
  const { game } = reader;
  const copies = await backupFiles(io, game);
  const gameFolders = await gameFoldersOf(io, game);
  const now = Date.now();
  const leftovers = [...copies.keys()].filter((path) => isLeftover(path, now));
  const paths = await copiesAmong(io, leftovers, gameFolders);
  let isIncomplete = false;
  if (game.unneededCopies && copies.size > paths.length) {
    const check: Check = { reader, copiesReader: newReader(io, createGame), copies, gameFolders, language };
    const listed = await watched(() => game.listCharacters(reader.io));
    // A partie none of whose saves can be read may not be listed at all.
    isIncomplete = !listed.isWhole || !listed.result?.length;
    for (const { id } of listed.result ?? []) {
      const { result: files, isWhole } = await watched(() => checkedCopies(check, id));
      if (files && isWhole) paths.push(...files);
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
export async function cleanUp(io: Io, createGame: CreateGame, agreed: CleanUpPlan, language: Language): Promise<CleanUpPlan | null> {
  if (!io.moveToTrash) throw new Error("Cleaning up needs the app's recycle bin access");
  const plan = await planCleanUp(io, createGame, language);
  if (toldOf(plan) !== toldOf(agreed)) return plan;
  if (plan.files.size > 0) await io.moveToTrash([...plan.files.keys()], await gameFoldersOf(io, createGame()));
  return null;
}

export const planBytes = (plan: CleanUpPlan): number => totalBytes(plan.files);
