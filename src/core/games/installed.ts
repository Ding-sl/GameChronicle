/**
 * Games installed on this PC, as the launchers (Steam, Epic, GOG, Xbox), Windows' own list
 * of recognized games and its uninstall list record them, plus the folders the user added
 * by hand. Only read: nothing is launched or written. The hub uses it to tell which
 * supported games are here and to list the others as not supported.
 */
import { joinPath, type DirEntry, type Io, type ProjectLink, type RequestStore } from "../io";
import type { GameModule } from "../types";
import { warn } from "../warnings";
import { steamLibraries } from "./steam";

/** `installer`: Windows' uninstall list (a game with its own installer); `manual`: added by the user. */
export type GameSource = "steam" | "epic" | "gog" | "xbox" | "windows" | "installer" | "manual";

const REQUEST_STORES: readonly GameSource[] = ["steam", "epic", "gog", "xbox"] satisfies RequestStore[];

const isRequestStore = (source: GameSource): source is RequestStore => REQUEST_STORES.includes(source);

/** The GitHub form asking for a game's support; its store goes along when a launcher knows it. */
export function requestLink(game: string, install?: InstalledGame): ProjectLink {
  return { gameRequest: { game, store: install && isRequestStore(install.source) ? install.source : null } };
}

/** A game folder the user added by hand (`manualGames` in the config). */
export interface ManualGame {
  name: string;
  path: string;
}

export interface InstalledGame {
  name: string;
  source: GameSource;
  /** Install folder; absent for games known only by their executable. */
  installDir?: string;
  steamAppId?: string;
  /** Main executable, when the source names it. */
  exePath?: string;
}

/** Steam's own tools, installed like games. */
const STEAM_TOOLS = /^(Steamworks Common Redistributables|SteamVR|Steam Linux Runtime|Proton\b|Steam Audio)/i;

/** Folder names that say nothing about the game, skipped when naming it from its exe. */
const GENERIC_FOLDERS = new Set([
  "bin", "binaries", "win64", "win32", "x64", "x86", "game", "retail", "content", "release", "shipping", "exe",
]);

const DRIVE_LETTERS = "CDEFGHIJKLMNOPQRSTUVWXYZ".split("");

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

function acfValue(text: string, key: string): string | undefined {
  return new RegExp(`"${key}"\\s+"([^"]*)"`, "i").exec(text)?.[1];
}

async function steamGames(io: Io): Promise<InstalledGame[]> {
  const games: InstalledGame[] = [];
  for (const library of await steamLibraries(io)) {
    const steamapps = joinPath(library, "steamapps");
    for (const entry of await listDirSafe(io, steamapps)) {
      if (entry.isDir || !/^appmanifest_\d+\.acf$/i.test(entry.name)) continue;
      const text = await io.readText(joinPath(steamapps, entry.name));
      const appId = text && acfValue(text, "appid");
      const name = text && acfValue(text, "name");
      if (!text || !appId || !name || STEAM_TOOLS.test(name)) continue;
      const folder = acfValue(text, "installdir");
      games.push({
        name,
        source: "steam",
        steamAppId: appId,
        ...(folder ? { installDir: joinPath(steamapps, "common", folder) } : {}),
      });
    }
  }
  return games;
}

interface EpicManifest {
  DisplayName?: unknown;
  InstallLocation?: unknown;
  LaunchExecutable?: unknown;
  AppCategories?: unknown;
  bIsIncompleteInstall?: unknown;
}

async function epicGames(io: Io, programData: string | null): Promise<InstalledGame[]> {
  if (!programData) return [];
  const dir = joinPath(programData, "Epic", "EpicGamesLauncher", "Data", "Manifests");
  const games: InstalledGame[] = [];
  for (const entry of await listDirSafe(io, dir)) {
    if (entry.isDir || !entry.name.toLowerCase().endsWith(".item")) continue;
    let manifest: EpicManifest;
    try {
      manifest = JSON.parse((await io.readText(joinPath(dir, entry.name))) ?? "null") ?? {};
    } catch {
      continue;
    }
    const { DisplayName: name, InstallLocation: installDir, LaunchExecutable: exe, AppCategories: categories } = manifest;
    if (typeof name !== "string" || typeof installDir !== "string" || manifest.bIsIncompleteInstall === true) continue;
    if (Array.isArray(categories) && !categories.includes("games")) continue;
    games.push({
      name,
      source: "epic",
      installDir,
      ...(typeof exe === "string" && exe ? { exePath: joinPath(installDir, exe) } : {}),
    });
  }
  return games;
}

/** Xbox app games: `<drive>:\XboxGames\<game>\Content`. */
async function xboxGames(io: Io): Promise<InstalledGame[]> {
  const games: InstalledGame[] = [];
  for (const letter of DRIVE_LETTERS) {
    const root = `${letter}:\\XboxGames`;
    for (const entry of await listDirSafe(io, root)) {
      const installDir = joinPath(root, entry.name);
      if (entry.isDir && (await io.exists(joinPath(installDir, "Content")))) {
        games.push({ name: entry.name, source: "xbox", installDir });
      }
    }
  }
  return games;
}

/**
 * Position, in the exe's folders, of the one that names the game: its first meaningful
 * parent folder. A folder inside a generic one (`<Edition>\Game\ME1\…`) is a part of the
 * game, so the name comes from above the generic folder. -1 when no folder fits.
 */
function gameFolderIndex(parts: string[]): number {
  const isGeneric = (folder: string) => GENERIC_FOLDERS.has(folder.toLowerCase());
  const isDrive = (folder: string) => /^[a-z]:$/i.test(folder);
  for (let i = parts.length - 1; i >= 0 && !isDrive(parts[i]); i--) {
    if (isGeneric(parts[i])) continue;
    if (i > 0 && isGeneric(parts[i - 1])) {
      let above = i - 2;
      while (above >= 0 && isGeneric(parts[above])) above--;
      if (above >= 0 && !isDrive(parts[above])) return above;
    }
    return i;
  }
  return -1;
}

const exeFolders = (exePath: string) => exePath.split(/[\\/]/).filter(Boolean).slice(0, -1);

/** Name of a game known only by its executable (see `gameFolderIndex`). */
export function nameFromExe(exePath: string): string {
  const parts = exeFolders(exePath);
  const i = gameFolderIndex(parts);
  return i >= 0 ? parts[i] : (exePath.split(/[\\/]/).pop() ?? exePath).replace(/\.exe$/i, "");
}

/** The game's folder for a game known only by its executable: the one that names it, else the exe's own. */
export function folderFromExe(exePath: string): string {
  const parts = exeFolders(exePath);
  const i = gameFolderIndex(parts);
  return parts.slice(0, i >= 0 ? i + 1 : parts.length).join("\\");
}

/**
 * Where a game is installed, for "Ouvrir dans l'explorateur": the folder its launcher or
 * Windows gave, else the one its module knows. Null when none exists on the disk.
 */
export async function installFolder(
  io: Io,
  install: InstalledGame | undefined,
  module?: Pick<GameModule, "installDir">,
): Promise<string | null> {
  const candidates = [
    install?.installDir,
    install?.exePath && folderFromExe(install.exePath),
    module?.installDir && (await module.installDir(io).catch(() => null)),
  ];
  for (const folder of candidates) {
    if (folder && (await io.exists(folder))) return folder;
  }
  return null;
}

/** A folder path in Windows form, without a trailing separator (registry values vary). */
export const normalizeDir = (path: string) => path.trim().replace(/\//g, "\\").replace(/\\+$/, "");

const isInside = (path: string, dir: string) => path.toLowerCase().startsWith(`${normalizeDir(dir).toLowerCase()}\\`);
const isAtOrInside = (path: string, dir: string) =>
  normalizeDir(path).toLowerCase() === normalizeDir(dir).toLowerCase() || isInside(path, dir);
const installDirs = (games: InstalledGame[]) => games.flatMap((g) => (g.installDir ? [g.installDir] : []));

const exeBase = (name: string) => (/\.exe$/i.test(name) ? name.slice(0, -4).toLowerCase() : null);

/**
 * Whether a folder holds a game built with a common engine, from the layout each one
 * leaves, with the game's own executable when that layout names it:
 * - Unreal: `Engine\Binaries` and a `<Project>\Content\Paks`; `<Project>\Binaries\Win64\*-Shipping.exe`;
 * - Unity: `UnityPlayer.dll`; `<Name>.exe` beside `<Name>_Data`;
 * - Source 2: `game\bin\win64`;
 * - Godot: `<Name>.pck` beside `<Name>.exe` (a pack embedded in the exe is not seen).
 * Null when none of them: the folder is not taken for a game.
 */
export async function findEngineGame(io: Io, dir: string): Promise<{ exePath?: string } | null> {
  const entries = await listDirSafe(io, dir);
  const files = entries.filter((e) => !e.isDir).map((e) => e.name);
  const folders = entries.filter((e) => e.isDir).map((e) => e.name);
  const hasFile = (name: string) => files.some((f) => f.toLowerCase() === name);
  const hasFolder = (name: string) => folders.some((f) => f.toLowerCase() === name);
  const withExe = (exe: string | undefined) => (exe ? { exePath: joinPath(dir, exe) } : {});

  if (hasFolder("engine") && (await io.exists(joinPath(dir, "Engine", "Binaries")))) {
    for (const project of folders) {
      if (project.toLowerCase() === "engine" || !(await io.exists(joinPath(dir, project, "Content", "Paks")))) continue;
      const bin = joinPath(project, "Binaries", "Win64");
      const exe = (await listDirSafe(io, joinPath(dir, bin))).find((e) => !e.isDir && /-shipping\.exe$/i.test(e.name));
      return withExe(exe && joinPath(bin, exe.name));
    }
  }
  if (hasFile("unityplayer.dll")) return withExe(files.find((f) => hasFolder(`${exeBase(f)}_data`)));
  if (await io.exists(joinPath(dir, "game", "bin", "win64"))) return {};
  const godot = files.find((f) => exeBase(f) !== null && hasFile(`${exeBase(f)}.pck`));
  return godot ? withExe(godot) : null;
}

/**
 * Programs of Windows' uninstall list whose folder holds a game (`findEngineGame`), not
 * already found elsewhere: games installed by their own installer, outside any launcher.
 */
async function programGames(
  io: Io,
  programs: { name: string; path: string }[],
  known: InstalledGame[],
): Promise<InstalledGame[]> {
  const skipped = installDirs(known);
  const games = new Map<string, InstalledGame>();
  for (const program of programs) {
    const installDir = normalizeDir(program.path);
    const key = installDir.toLowerCase();
    if (!installDir || games.has(key) || skipped.some((d) => isAtOrInside(installDir, d))) continue;
    if (!(await io.exists(installDir))) continue;
    const found = await findEngineGame(io, installDir);
    if (found) games.set(key, { name: program.name.trim(), source: "installer", installDir, ...found });
  }
  return [...games.values()];
}

/** Name proposed for a folder added by hand: its own name (`M:\Games\Foo` gives "Foo"). */
export function folderName(folder: string): string {
  return folder.split(/[\\/]/).filter(Boolean).pop()?.replace(/:$/, "") ?? "";
}

/** A folder the user added: their name, and the game's executable when its engine names it. */
async function manualGame(io: Io, game: ManualGame): Promise<InstalledGame> {
  const installDir = normalizeDir(game.path);
  const found = await findEngineGame(io, installDir).catch(() => null);
  return { name: game.name, source: "manual", installDir, ...found };
}

/**
 * Games Windows recognized when they ran, still present and not already found elsewhere.
 * Executables under Windows or the user's AppData (runtimes, launchers' helpers) are left out.
 */
async function recognizedGames(io: Io, exes: string[], known: InstalledGame[]): Promise<InstalledGame[]> {
  const skipped = [...installDirs(known), joinPath(io.homeDir, "AppData")];
  const games = new Map<string, InstalledGame>();
  for (const exePath of exes) {
    const key = exePath.toLowerCase();
    if (games.has(key) || /^[a-z]:\\windows\\/i.test(exePath) || skipped.some((d) => isInside(exePath, d))) continue;
    if (!(await io.exists(exePath))) continue;
    games.set(key, { name: nameFromExe(exePath), source: "windows", exePath });
  }
  return [...games.values()];
}

/** One failing source (a malformed file, a launcher half removed) does not stop the others. */
async function orNothing(source: string, read: () => Promise<InstalledGame[]>): Promise<InstalledGame[]> {
  try {
    return await read();
  } catch (error) {
    console.warn(`Installed games from ${source} not read`, error);
    return [];
  }
}

/**
 * Launchers keep their record of a game whose folder was deleted by hand or left behind by
 * an uninstall (a Steam manifest, an Epic `.item`): only games still on the disk count.
 */
async function stillOnDisk(io: Io, games: InstalledGame[]): Promise<InstalledGame[]> {
  const present = await Promise.all(games.map((g) => !g.installDir || io.exists(g.installDir)));
  return games.filter((_, i) => present[i]);
}

/**
 * Every game the launchers and Windows know of on this PC, after the folders the user added.
 * A folder added by hand wins over any other record of the same folder (or of one inside it).
 */
export async function scanInstalledGames(io: Io, manualGames: ManualGame[] = []): Promise<InstalledGame[]> {
  const registry = await io.readGameRegistry?.().catch((error: unknown) => {
    console.warn("Game registry not read", error);
    return null;
  });
  const manual = await stillOnDisk(io, await Promise.all(manualGames.map((g) => manualGame(io, g))));
  const manualDirs = installDirs(manual);
  const launchers = (
    await stillOnDisk(io, [
      ...(await orNothing("Steam", () => steamGames(io))),
      ...(await orNothing("Epic", () => epicGames(io, registry?.programData ?? null))),
      ...(registry?.gogGames ?? []).map((g): InstalledGame => ({ name: g.name, source: "gog", installDir: g.path })),
      ...(await orNothing("Xbox", () => xboxGames(io))),
    ])
  ).filter((g) => !g.installDir || !manualDirs.some((d) => isAtOrInside(g.installDir ?? "", d)));
  const known = [...manual, ...launchers];
  const programs = await orNothing("uninstall list", () => programGames(io, registry?.installedPrograms ?? [], known));
  known.push(...programs);
  const recognized = await orNothing("Windows", () => recognizedGames(io, registry?.recognizedExes ?? [], known));
  return [...known, ...recognized];
}

/** What a module offers to be recognized among installed games. */
export type GameIdentity = Pick<GameModule, "id" | "steamAppIds" | "processNames" | "isOwnExe">;

const exeName = (path: string) => path.split(/[\\/]/).pop()?.toLowerCase() ?? "";

/** Whether an executable is the module's: by its name, and by what the module says of it when another game has the same. */
async function isExeOf(io: Io, module: GameIdentity, path: string): Promise<boolean> {
  const isNamed = module.processNames?.some((name) => name.toLowerCase() === exeName(path)) ?? false;
  return isNamed && ((await module.isOwnExe?.(io, path)) ?? true);
}

/** Folders of an install folder where games keep their executable, or folders with it. */
const EXE_FOLDERS = new Set(["bin", "bin64", "game"]);
/** Followed below those, as in "Game\ME1\Binaries\Win64". */
const BUILD_FOLDERS = new Set(["binaries", "win64"]);

/**
 * The files of an install folder among which a game's executable is: its own, those of `EXE_FOLDERS`, of the
 * folders in them, and of the `BUILD_FOLDERS` of these.
 */
async function exeCandidates(io: Io, installDir: string): Promise<string[]> {
  const paths: string[] = [];
  const look = async (dir: string, depth: number): Promise<void> => {
    // Known to be there: `listDirSafe` would take one out of reach for one that is gone.
    const entries = await io.listDir(dir).catch((error: unknown) => {
      warn("names", "Folder of an installed game not read: it may be listed as not supported", error, dir);
      return [];
    });
    for (const { name, isDir } of entries) {
      if (!isDir) paths.push(joinPath(dir, name));
      else if (depth === 0 ? EXE_FOLDERS.has(name.toLowerCase()) : depth === 1 || BUILD_FOLDERS.has(name.toLowerCase())) {
        await look(joinPath(dir, name), depth + 1);
      }
    }
  };
  await look(installDir, 0);
  return paths;
}

/** Id of the supported game this installed game is, or null. */
export async function matchModule(io: Io, game: InstalledGame, modules: GameIdentity[]): Promise<string | null> {
  for (const module of modules) {
    if (game.steamAppId && module.steamAppIds?.includes(game.steamAppId)) return module.id;
    if (game.exePath && (await isExeOf(io, module, game.exePath))) return module.id;
  }
  // Not every source names the executable, nor every module its Steam id: look for it in the install folder.
  const others = game.steamAppId ? modules.filter((module) => !module.steamAppIds?.length) : modules;
  if (!game.installDir || others.length === 0) return null;
  const files = await exeCandidates(io, game.installDir);
  for (const module of others) {
    for (const path of files) if (await isExeOf(io, module, path)) return module.id;
  }
  return null;
}

export interface InstalledGames {
  /** Supported games a launcher or Windows knows of. */
  supported: Set<string>;
  /** How a launcher or Windows knows each supported game (the first match), by module id. */
  installs: Map<string, InstalledGame>;
  /** The names of all their copies: two launchers may call one game differently. */
  supportedNames: string[];
  /** Names of the other games, sorted, each once. */
  unsupported: string[];
  /** How a launcher or Windows knows each of those names (the first match), for its image. */
  unsupportedInstalls: Map<string, InstalledGame>;
}

/** A game's name without what launchers write differently: case, spaces and punctuation. */
export const comparableName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Splits the installed games into supported ones (by module id) and the rest. */
export async function classifyInstalledGames(
  io: Io,
  games: InstalledGame[],
  modules: GameIdentity[],
): Promise<InstalledGames> {
  const supported = new Set<string>();
  const installs = new Map<string, InstalledGame>();
  const supportedNames: string[] = [];
  const unsupported = new Map<string, InstalledGame>();
  for (const game of games) {
    const id = await matchModule(io, game, modules);
    if (id) {
      supported.add(id);
      supportedNames.push(game.name);
      if (!installs.has(id)) installs.set(id, game);
    } else if (!unsupported.has(comparableName(game.name))) unsupported.set(comparableName(game.name), game);
  }
  const others = [...unsupported.values()].sort((a, b) => a.name.localeCompare(b.name));
  return {
    supported,
    installs,
    supportedNames,
    unsupported: others.map((game) => game.name),
    unsupportedInstalls: new Map(others.map((game) => [game.name, game])),
  };
}
