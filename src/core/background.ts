/**
 * Updates the app runs without a chronicle on screen: when a watched game closes, or from
 * the notification area icon. They only write a chronicle already begun: writing a whole
 * playthrough is long, and always asked for on its chronicle's screen. The saves of a
 * chronicle not begun are still copied when its game closes.
 */
import type { Io } from "./io";
import { loadChronicle } from "./store";
import type { CharacterSummary, GameModule } from "./types";
import { warn } from "./warnings";

/** The party of the game's latest save, and whether its chronicle has at least one episode; null without a save. */
export async function latestParty(io: Io, game: GameModule): Promise<{ party: CharacterSummary; isBegun: boolean } | null> {
  const characters = await game.listCharacters(io);
  if (characters.length === 0) return null;
  const party = characters.reduce((a, b) => (b.lastPlayedMs > a.lastPlayedMs ? b : a));
  return { party, isBegun: await isBegun(io, game, party.id) };
}

async function isBegun(io: Io, game: GameModule, characterId: string): Promise<boolean> {
  const chronicle = await loadChronicle(io, game.id, characterId);
  return Object.keys(chronicle.episodes).length > 0;
}

/** A party of the game by its id, and whether its chronicle has begun; null when it has no save any more. */
export async function partyById(io: Io, game: GameModule, id: string): Promise<{ party: CharacterSummary; isBegun: boolean } | null> {
  const party = (await game.listCharacters(io)).find((c) => c.id === id);
  return party ? { party, isBegun: await isBegun(io, game, party.id) } : null;
}

/**
 * The party a background update writes for: the one of the game's latest save, when its
 * chronicle has at least one episode; null otherwise.
 */
export async function backgroundParty(io: Io, game: GameModule): Promise<CharacterSummary | null> {
  const latest = await latestParty(io, game);
  return latest?.isBegun ? latest.party : null;
}

/** The game whose latest save is the most recent; null when none has a save. */
export async function lastPlayedGame(io: Io, games: GameModule[]): Promise<GameModule | null> {
  let found: { game: GameModule; ms: number } | null = null;
  for (const game of games) {
    const characters = await game.listCharacters(io).catch((error: unknown) => {
      warn("saves", "Parties not listed", error);
      return [];
    });
    for (const c of characters) {
      if (!found || c.lastPlayedMs > found.ms) found = { game, ms: c.lastPlayedMs };
    }
  }
  return found?.game ?? null;
}

/** Games that were running at the previous check and are not any more. */
export function closedGames(wasRunning: ReadonlySet<string>, isRunning: ReadonlySet<string>): string[] {
  return [...wasRunning].filter((id) => !isRunning.has(id));
}
