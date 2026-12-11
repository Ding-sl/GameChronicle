/**
 * Order of the games on the games screens and in their sidebar: by name, either way, or
 * the last played first. Only reads what the app already reads.
 */
import type { GameSort } from "./appearance";
import { joinPath, type Io } from "./io";
import type { GameModule } from "./types";

interface Sortable {
  /** Same key as in the `dates` map. */
  key: string;
  name: string;
}

/**
 * The games in the chosen order. "recent" puts the games with a date first, newest first,
 * then the others by name. Names compare as the language does ("é" with "e", "2" before "10").
 */
export function sortGames<T extends Sortable>(
  items: T[],
  sort: GameSort,
  language: string,
  dates: ReadonlyMap<string, number> = new Map(),
): T[] {
  const collator = new Intl.Collator(language, { sensitivity: "base", numeric: true });
  const byName = (a: T, b: T) => collator.compare(a.name, b.name);
  const sorted = [...items];
  if (sort === "name") return sorted.sort(byName);
  if (sort === "name-desc") return sorted.sort((a, b) => byName(b, a));
  return sorted.sort((a, b) => {
    const dateA = dates.get(a.key);
    const dateB = dates.get(b.key);
    if (dateA !== undefined && dateB !== undefined && dateA !== dateB) return dateB - dateA;
    if (dateA !== undefined && dateB === undefined) return -1;
    if (dateA === undefined && dateB !== undefined) return 1;
    return byName(a, b);
  });
}

/** When a supported game was last played: its most recent save, or null without saves. */
export async function lastPlayedMs(io: Io, game: GameModule): Promise<number | null> {
  const characters = await game.listCharacters(io);
  return characters.length > 0 ? Math.max(...characters.map((c) => c.lastPlayedMs)) : null;
}

/** When a folder last changed, read from its parent's listing; null when it is not there. */
export async function folderModifiedMs(io: Io, folder: string): Promise<number | null> {
  const parts = folder.replace(/[\\/]+$/, "").split(/[\\/]/);
  const name = parts.pop()?.toLowerCase();
  if (!name || parts.length === 0) return null;
  const parent = parts.length === 1 ? `${parts[0]}\\` : joinPath(...parts);
  const entries = await io.listDir(parent).catch(() => []);
  const entry = entries.find((e) => e.isDir && e.name.toLowerCase() === name);
  return entry ? entry.mtimeMs : null;
}
