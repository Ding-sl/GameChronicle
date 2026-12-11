import { useEffect, useState } from "react";
import { findArtwork, initialsOf, type ArtworkIdentity, type GameArtwork } from "../core/games/artwork";
import type { InstalledGame } from "../core/games/installed";
import type { IconPixels, Io } from "../core/io";

/** Larger files are not images a launcher caches for a tile: left out. */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const BASE64_CHUNK = 0x8000;
const MIME_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  ico: "image/x-icon",
};

/**
 * A tile's wide image, a square icon of fixed size (table rows, games sidebar), the large
 * image at the top of a game's page, or the chronicle's band.
 */
export type ArtKind = "banner" | "icon" | "detail" | "hero";

/** For installed games no module reads: only what the scan knows of them. */
export const NO_MODULE: ArtworkIdentity = {};

/** An image ready to show; `isIcon` for a small square image centred on a coloured area. */
interface LoadedArt {
  src: string;
  isIcon: boolean;
}

/** Per module object: rebuilt modules (new paths in the settings) look again. */
const artworkCache = new WeakMap<ArtworkIdentity, Map<string, Promise<GameArtwork>>>();
/** Images as data URLs (the CSP allows no other local source), by file path. */
const imageCache = new Map<string, Promise<string | null>>();

function artworkOf(io: Io, game: ArtworkIdentity, install?: InstalledGame): Promise<GameArtwork> {
  let byInstall = artworkCache.get(game);
  if (!byInstall) artworkCache.set(game, (byInstall = new Map()));
  const key = install
    ? `${install.source}|${install.steamAppId ?? ""}|${install.installDir ?? ""}|${install.exePath ?? ""}`
    : "";
  let art = byInstall.get(key);
  if (!art) {
    art = findArtwork(io, game, install).catch((error: unknown) => {
      console.warn("Game images not found", error);
      return {};
    });
    byInstall.set(key, art);
  }
  return art;
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
  }
  return btoa(binary);
}

async function fileDataUrl(io: Io, path: string): Promise<string | null> {
  const mime = MIME_TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()];
  if (!mime) return null;
  const bytes = await io.readBytes(path, MAX_IMAGE_BYTES + 1);
  return bytes.length > MAX_IMAGE_BYTES ? null : `data:${mime};base64,${base64(bytes)}`;
}

function pixelsDataUrl({ width, height, rgba }: IconPixels): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context || rgba.length !== width * height * 4) return null;
  context.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return canvas.toDataURL("image/png");
}

function imageOf(io: Io, path: string, isExe: boolean): Promise<string | null> {
  const key = `${isExe ? "exe" : "file"}:${path}`;
  let image = imageCache.get(key);
  if (!image) {
    const load = isExe
      ? io.readExeIcon
        ? io.readExeIcon(path).then(pixelsDataUrl)
        : Promise.resolve(null)
      : fileDataUrl(io, path);
    image = load.catch((error: unknown) => {
      console.warn("Game image not read", error);
      return null;
    });
    imageCache.set(key, image);
  }
  return image;
}

/**
 * The best image for this place: a tile takes the store's banner, else a square logo or
 * the exe icon; an icon the exe's, else Steam's or the logo, never a shrunk banner; a
 * game's page the hero, else the banner or the logo; the chronicle's band only the hero.
 */
async function loadArt(io: Io, game: ArtworkIdentity, kind: ArtKind, install?: InstalledGame): Promise<LoadedArt | null> {
  const art = await artworkOf(io, game, install);
  type Choice = [path: string | undefined, isIcon: boolean, isExe: boolean];
  const banner: Choice = [art.banner, false, false];
  const logo: Choice = [art.logo, true, false];
  const exe: Choice = [art.exe, true, true];
  const hero: Choice = [art.hero, false, false];
  const choices: Record<ArtKind, Choice[]> = {
    hero: [hero],
    detail: [hero, banner, logo],
    banner: [banner, logo, exe],
    icon: [exe, [art.icon, true, false], logo],
  };
  for (const [path, isIcon, isExe] of choices[kind]) {
    const src = path && (await imageOf(io, path, isExe));
    if (src) return { src, isIcon };
  }
  return null;
}

interface Props {
  io: Io;
  /** A game module, or `NO_MODULE` for a game known only from the scan. */
  game: ArtworkIdentity;
  /** For the initials when no image is found. */
  name: string;
  kind: ArtKind;
  /** How a launcher knows the game, once the scan at launch has matched it. */
  install?: InstalledGame;
}

/**
 * A game's image, decorative (the game's name is always written next to it): a store
 * image, a logo or icon on a coloured area, or the game's initials. The chronicle's band
 * and a game page's image show only when there is one.
 */
export function GameArt({ io, game, name, kind, install }: Props) {
  // undefined while loading, null when there is no image.
  const [art, setArt] = useState<LoadedArt | null | undefined>(undefined);

  useEffect(() => {
    let isCurrent = true;
    loadArt(io, game, kind, install).then((loaded) => {
      if (isCurrent) setArt(loaded);
    });
    return () => {
      isCurrent = false;
    };
  }, [io, game, kind, install]);

  if (kind === "hero") {
    return art ? <img className="chronicle-hero" src={art.src} alt="" /> : null;
  }
  if (kind === "detail") {
    return art ? (
      <span className={`game-detail-art${art.isIcon ? " is-logo" : ""}`} aria-hidden="true">
        <img src={art.src} alt="" />
      </span>
    ) : null;
  }
  const classes = `game-art is-${kind}${art?.isIcon ? " is-logo" : ""}${art === null ? " is-initials" : ""}`;
  return (
    <span className={classes} aria-hidden="true">
      {art ? <img src={art.src} alt="" /> : art === null ? initialsOf(name) : null}
    </span>
  );
}
