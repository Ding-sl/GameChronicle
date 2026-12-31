/**
 * Deleting a game from the app: its chronicles, notes, tasks, import safety copies and
 * caches go to the recycle bin, and optionally the save copies its backups made. Only on
 * an explicit, confirmed request.
 */
import { joinPath, type Io } from "./io";
import { loadNotes, loadTodos } from "./store";
import { storedCharacterIds } from "./transfer";
import { BACKUP_SETTING, type GameModule } from "./types";

export interface GameDataSummary {
  characters: number;
  /** Non-empty notes, all characters together. */
  notes: number;
  tasks: number;
  /** Folders of save copies made by the game's backups. */
  backupFolders: string[];
  backupBytes: number;
}

/** Every save copy of the game, by path, with its size. */
export async function backupFiles(io: Io, game: GameModule): Promise<Map<string, number>> {
  const files = new Map<string, number>();
  const addFrom = async (dir: string) => {
    for (const entry of await io.listDir(dir)) {
      const path = joinPath(dir, entry.name);
      if (entry.isDir) await addFrom(path);
      else files.set(path, entry.size);
    }
  };
  for (const dir of await game.backupFolders(io)) await addFrom(dir);
  return files;
}

export const totalBytes = (files: Map<string, number>): number => [...files.values()].reduce((sum, size) => sum + size, 0);

/** Where the game keeps its own files, by setting, the default folders included: nothing of it is ever removed. */
export async function gameFoldersOf(io: Io, game: GameModule): Promise<Record<string, string>> {
  const folders = Object.entries(await game.resolveFolders(io));
  return Object.fromEntries(folders.flatMap(([key, path]) => (key !== BACKUP_SETTING && path ? [[key, path]] : [])));
}

export async function summarizeGameData(io: Io, game: GameModule): Promise<GameDataSummary> {
  const ids = await storedCharacterIds(io, game.id);
  let notes = 0;
  let tasks = 0;
  for (const id of ids) {
    notes += Object.values(await loadNotes(io, game.id, id)).filter((n) => n.trim() !== "").length;
    tasks += (await loadTodos(io, game.id, id)).length;
  }
  const backupFolders = await game.backupFolders(io);
  const backupBytes = totalBytes(await backupFiles(io, game));
  return { characters: ids.length, notes, tasks, backupFolders, backupBytes };
}

/** The game's own files in the app's data folder: characters, safety copies, caches. */
export async function appDataPaths(io: Io, gameId: string): Promise<string[]> {
  const paths: string[] = [];
  for (const dir of [joinPath(io.dataDir, gameId), joinPath(io.dataDir, "import-backups", gameId)]) {
    if (await io.exists(dir)) paths.push(dir);
  }
  const cache = joinPath(io.dataDir, "cache");
  if (await io.exists(cache)) {
    for (const entry of await io.listDir(cache)) {
      if (!entry.isDir && entry.name.startsWith(`${gameId}-`)) paths.push(joinPath(cache, entry.name));
    }
  }
  return paths;
}

/**
 * Moves the game's data to the recycle bin, and its save copies when `withBackups`. Must
 * run before the game's settings leave the config: the Rust side checks backup folders
 * against it.
 */
export async function deleteGameData(io: Io, game: GameModule, withBackups: boolean): Promise<void> {
  if (!io.moveToTrash) throw new Error("Deleting needs the app's recycle bin access");
  const paths = [...(await appDataPaths(io, game.id)), ...(withBackups ? await game.backupFolders(io) : [])];
  if (paths.length > 0) await io.moveToTrash(paths, await gameFoldersOf(io, game));
}
