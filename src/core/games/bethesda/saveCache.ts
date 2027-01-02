import type { Io } from "../../io";
import { joinPath } from "../../io";
import { warn, type WarningArea } from "../../warnings";

const CACHE_VERSION = 1;

interface SaveCache<T> {
  version: number;
  /** Save file -> what was read from it; a save never changes once written. */
  saves: Record<string, T>;
}

/**
 * What `read` finds in each save (`saveFile` -> its path), cached per character in the app
 * data since reading a save means decompressing about 10 MB. Saves it cannot read are left
 * out, with a warning.
 */
export async function readCachedSaves<T>(
  io: Io,
  cacheName: string,
  savePaths: Map<string, string>,
  read: (bytes: Uint8Array, file: string) => Promise<T>,
  failure: { area: WarningArea; message: string },
): Promise<Map<string, T>> {
  const cachePath = joinPath(io.dataDir, "cache", cacheName);
  let cache: SaveCache<T> = { version: CACHE_VERSION, saves: {} };
  try {
    const stored = JSON.parse((await io.readText(cachePath)) ?? "null") as SaveCache<T> | null;
    if (stored?.version === CACHE_VERSION) cache = stored;
  } catch (error) {
    warn("cache", "Unreadable cache of the saves; it will be rebuilt", error, cacheName);
  }
  const out = new Map<string, T>();
  let isChanged = false;
  for (const [file, path] of savePaths) {
    if (!(file in cache.saves)) {
      try {
        cache.saves[file] = await read(await io.readBytes(path), file);
        isChanged = true;
      } catch (error) {
        warn(failure.area, failure.message, error, file);
        continue;
      }
    }
    out.set(file, cache.saves[file]);
  }
  if (isChanged) await io.writeText(cachePath, JSON.stringify(cache));
  return out;
}
