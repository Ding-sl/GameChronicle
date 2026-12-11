/** Finding games and their Steam folders without any setting from the user. */
import { joinPath, type Io } from "../io";

/** Steam's default install folders, used when the registry does not say where it is. */
const STEAM_ROOTS = ["C:\\Program Files (x86)\\Steam", "C:\\Program Files\\Steam"];

/** Steam's install folder from the registry (forward slashes there), then the defaults. */
async function steamRootCandidates(io: Io): Promise<string[]> {
  const fromRegistry = (await io.readGameRegistry?.().catch(() => null))?.steamPath;
  const roots = fromRegistry ? [fromRegistry.replace(/\//g, "\\"), ...STEAM_ROOTS] : STEAM_ROOTS;
  return [...new Map(roots.map((r) => [r.toLowerCase(), r])).values()];
}

/** Steam's install folders found on this PC (each holds `steamapps` and `appcache`). */
export async function steamRoots(io: Io): Promise<string[]> {
  const roots: string[] = [];
  for (const root of await steamRootCandidates(io)) if (await io.exists(joinPath(root, "steamapps"))) roots.push(root);
  return roots;
}

/** Every Steam library folder: the install folders, then the libraries they list. */
export async function steamLibraries(io: Io): Promise<string[]> {
  const libraries: string[] = [];
  for (const root of await steamRootCandidates(io)) {
    const vdf = await io.readText(joinPath(root, "steamapps", "libraryfolders.vdf"));
    if (vdf === null) continue;
    libraries.push(root);
    for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libraries.push(m[1].replace(/\\\\/g, "\\"));
  }
  return [...new Map(libraries.map((l) => [l.toLowerCase(), l])).values()];
}

/**
 * `steamapps\common\<folder>` in the first library where `probe` (a path inside it)
 * exists; null when the game is not found.
 */
export async function findSteamGame(io: Io, folder: string, probe: string[]): Promise<string | null> {
  for (const library of await steamLibraries(io)) {
    const dir = joinPath(library, "steamapps", "common", folder);
    if (await io.exists(joinPath(dir, ...probe))) return dir;
  }
  return null;
}

/** `userdata\<account>\<appId>\remote` folders of Steam Cloud saves, for every account. */
export async function findSteamCloudDirs(io: Io, appId: string): Promise<string[]> {
  const dirs: string[] = [];
  for (const root of await steamRoots(io)) {
    const userdata = joinPath(root, "userdata");
    if (!(await io.exists(userdata))) continue;
    for (const account of await io.listDir(userdata)) {
      const dir = joinPath(userdata, account.name, appId, "remote");
      if (account.isDir && (await io.exists(dir))) dirs.push(dir);
    }
  }
  return dirs;
}
