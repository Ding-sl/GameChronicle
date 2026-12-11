/**
 * Images of a game for its tile and its chronicle, taken from what is already on this PC:
 * the store images a launcher caches, else the icon of the game's executable. Only read;
 * nothing is downloaded and nothing from a game is kept.
 */
import { joinPath, type Io } from "../io";
import type { GameModule } from "../types";
import type { InstalledGame } from "./installed";
import { steamRoots } from "./steam";

export interface GameArtwork {
  /** Wide store image (Steam's header, 460×215). */
  banner?: string;
  /** Portrait store image (Steam's 600×900 library capsule). */
  cover?: string;
  /** Large background (Steam's library hero), for the band under a chronicle's title. */
  hero?: string;
  /** Square image from the store: Xbox package logo, GOG icon. */
  logo?: string;
  /** Steam's small square icon of the app (32 px). */
  icon?: string;
  /** Executable whose icon stands in when no store image fits. */
  exe?: string;
}

/** What a module offers to find its images. */
export type ArtworkIdentity = Pick<GameModule, "steamAppIds" | "processNames" | "installDir">;

type SteamKind = "banner" | "cover" | "hero" | "icon";

/**
 * File names in `appcache\librarycache\<appid>\` (and in its hashed subfolders, where
 * Steam also keeps localized versions such as `library_600x900_french.jpg`).
 */
const STEAM_FILES: Record<SteamKind, RegExp> = {
  banner: /^(header|library_header)(_[a-z]+)?\.jpg$/i,
  cover: /^library_600x900(_[a-z]+)?\.jpg$/i,
  hero: /^library_hero(?!_blur)(_[a-z]+)?\.jpg$/i,
  /** Named after its hash; only kept directly in the app's folder. */
  icon: /^[0-9a-f]{40}\.jpg$/i,
};

/** Steam's older layout: `appcache\librarycache\<appid>_header.jpg`, side by side. */
const STEAM_FLAT_FILES: Record<SteamKind, string> = {
  banner: "header.jpg",
  cover: "library_600x900.jpg",
  hero: "library_hero.jpg",
  icon: "icon.jpg",
};

async function listSafe(io: Io, dir: string) {
  return (await io.exists(dir)) ? io.listDir(dir).catch(() => []) : [];
}

/** Steam images of one app in one Steam install: plain names first, then localized ones. */
async function steamImages(io: Io, root: string, appId: string): Promise<Partial<Record<SteamKind, string>>> {
  const cache = joinPath(root, "appcache", "librarycache");
  const dir = joinPath(cache, appId);
  const files: string[] = [];
  const nested: string[] = [];
  for (const entry of await listSafe(io, dir)) {
    if (!entry.isDir) {
      files.push(joinPath(dir, entry.name));
      continue;
    }
    for (const inner of await listSafe(io, joinPath(dir, entry.name))) {
      if (!inner.isDir) nested.push(joinPath(dir, entry.name, inner.name));
    }
  }
  const found: Partial<Record<SteamKind, string>> = {};
  for (const kind of Object.keys(STEAM_FILES) as SteamKind[]) {
    const plain = [...files, ...nested].find((path) => fileName(path).toLowerCase() === STEAM_FLAT_FILES[kind]);
    const candidates = kind === "icon" ? files : [...files, ...nested];
    const any = candidates.find((path) => STEAM_FILES[kind].test(fileName(path)));
    const flat = joinPath(cache, `${appId}_${STEAM_FLAT_FILES[kind]}`);
    const path = plain ?? any ?? ((await io.exists(flat)) ? flat : undefined);
    if (path) found[kind] = path;
  }
  return found;
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Number in a resource qualifier (`Logo.scale-200.png`, `Logo.targetsize-256.png`). */
const QUALIFIED = /^(.*)\.(?:scale|targetsize)-(\d+)(?:_[a-z-]+)*(\.[a-z]+)$/i;

/**
 * An image named in an appxmanifest, which may only exist with a scale or size qualifier:
 * the largest of those.
 */
async function packageImage(io: Io, content: string, relative: string): Promise<string | undefined> {
  const path = joinPath(content, relative.replace(/\//g, "\\"));
  if (await io.exists(path)) return path;
  const slash = path.lastIndexOf("\\");
  const dir = path.slice(0, slash);
  const wanted = path.slice(slash + 1).toLowerCase();
  let best: { name: string; size: number } | undefined;
  for (const entry of await listSafe(io, dir)) {
    const m = entry.isDir ? null : QUALIFIED.exec(entry.name);
    if (!m || `${m[1]}${m[3]}`.toLowerCase() !== wanted) continue;
    const size = Number(m[2]);
    if (!best || size > best.size) best = { name: entry.name, size };
  }
  return best && joinPath(dir, best.name);
}

/** Xbox app game: the square logo its package declares, else its store logo. */
async function xboxLogo(io: Io, installDir: string): Promise<string | undefined> {
  const content = joinPath(installDir, "Content");
  const manifest = await io.readText(joinPath(content, "appxmanifest.xml")).catch(() => null);
  if (!manifest) return undefined;
  const candidates = [
    /Square150x150Logo="([^"]+)"/i.exec(manifest)?.[1],
    /<Logo>\s*([^<]+?)\s*<\/Logo>/i.exec(manifest)?.[1],
  ];
  for (const relative of candidates) {
    const path = relative && (await packageImage(io, content, relative));
    if (path) return path;
  }
  return undefined;
}

/** GOG game: the `goggame-<id>.ico` its installer leaves in the game folder. */
async function gogIcon(io: Io, installDir: string): Promise<string | undefined> {
  const icon = (await listSafe(io, installDir)).find((e) => !e.isDir && /^goggame-\d+\.ico$/i.test(e.name));
  return icon && joinPath(installDir, icon.name);
}

/** The game's executable: named by its launcher, else one of its process names in its folder. */
async function executable(io: Io, game: ArtworkIdentity, install?: InstalledGame): Promise<string | undefined> {
  if (install?.exePath && (await io.exists(install.exePath))) return install.exePath;
  const dirs = [install?.installDir, await game.installDir?.(io).catch(() => null)];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const name of game.processNames ?? []) {
      const path = joinPath(dir, name);
      if (await io.exists(path)) return path;
    }
  }
  return undefined;
}

/**
 * Every image found for a game. `install` is how a launcher or Windows knows it, when the
 * scan at launch matched it; Steam's cache is searched by app id in any case.
 */
export async function findArtwork(io: Io, game: ArtworkIdentity, install?: InstalledGame): Promise<GameArtwork> {
  const art: GameArtwork = {};
  const appIds = [...new Set([...(game.steamAppIds ?? []), ...(install?.steamAppId ? [install.steamAppId] : [])])];
  if (appIds.length > 0) {
    for (const root of await steamRoots(io)) {
      for (const appId of appIds) {
        const images = await steamImages(io, root, appId);
        art.banner ??= images.banner;
        art.cover ??= images.cover;
        art.hero ??= images.hero;
        art.icon ??= images.icon;
      }
    }
  }
  if (install?.installDir && install.source === "xbox") art.logo = await xboxLogo(io, install.installDir);
  if (install?.installDir && install.source === "gog") art.logo = await gogIcon(io, install.installDir);
  const exe = await executable(io, game, install);
  if (exe) art.exe = exe;
  return Object.fromEntries(Object.entries(art).filter(([, path]) => path !== undefined)) as GameArtwork;
}

/** Leading words that say nothing about a game. */
const ARTICLES = new Set(["the", "a", "an", "le", "la", "les", "l", "der", "die", "das", "el", "los", "las", "o", "os"]);

/** Up to two letters standing for the game on a tile without any image ("CR", "ES"). */
export function initialsOf(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const meaningful = words.length > 1 && ARTICLES.has(words[0].toLowerCase()) ? words.slice(1) : words;
  return meaningful
    .slice(0, 2)
    .map((word) => [...word][0].toLocaleUpperCase())
    .join("");
}
