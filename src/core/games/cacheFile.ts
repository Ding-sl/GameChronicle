import { joinPath, type Io } from "../io";
import { warn } from "../warnings";

/**
 * Files of the app's cache folder, which spare a module from reading the same thing at each start.
 * Nothing depends on them: one that is missing, damaged or of another version is made again.
 */
interface CacheFile<T> {
  version: string;
  content: T;
}

const pathOf = (io: Io, name: string) => joinPath(io.dataDir, "cache", name);

/** `name` starts with the game's id, so that the file goes with the game's data when it is deleted. */
export async function readCache<T>(io: Io, name: string, version: string): Promise<T | null> {
  try {
    const stored = JSON.parse((await io.readText(pathOf(io, name))) ?? "null") as CacheFile<T> | null;
    return stored?.version === version ? stored.content : null;
  } catch (error) {
    warn("cache", "Unreadable cache; it will be made again", error, name);
    return null;
  }
}

export async function writeCache<T>(io: Io, name: string, version: string, content: T): Promise<void> {
  try {
    await io.writeText(pathOf(io, name), JSON.stringify({ version, content } satisfies CacheFile<T>));
  } catch (error) {
    warn("cache", "Cache not written", error, name);
  }
}
