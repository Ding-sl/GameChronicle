/**
 * The playthrough seen as a whole, from what each episode already holds: nothing more is
 * read. Only what the saves say: a duration they do not give is counted as missing, never
 * guessed nor taken from an estimate, and the places are those where the game set each save.
 * Its dates are those of the episodes: a module may date the first ones from what a later save
 * tells, before any save known.
 */
import { episodePlaytimeSec, type EpisodeSource } from "./timeline";

export interface JourneyPlace {
  name: string;
  /** Numbers of the episodes with a save there, oldest first. */
  episodes: number[];
}

export interface Journey {
  /** From the first date told to the last. */
  startMs: number;
  endMs: number;
  /** The known durations added up; absent when none is. */
  playtimeSec?: number;
  /** Episodes whose duration is not known: `playtimeSec` leaves them out. */
  unknownPlaytimeCount: number;
  hasLevels: boolean;
  /** At the last save; absent when that one does not say. */
  level?: number;
  /** Each place once, in the order they first appear. */
  places: JourneyPlace[];
}

const hasLevel = (ep: EpisodeSource) => ep.levelEnd !== undefined;

/** False when there is nothing to add to the episodes: neither playtime, level nor place in any of them. */
export const hasJourney = (episodes: EpisodeSource[]): boolean =>
  episodes.some((ep) => hasLevel(ep) || ep.locations.length > 0 || episodePlaytimeSec(ep) !== undefined);

/** `episodes`: oldest first, at least one. */
export function journeyOf(episodes: EpisodeSource[]): Journey {
  const last = episodes[episodes.length - 1];
  const durations = episodes.map(episodePlaytimeSec).filter((sec) => sec !== undefined);
  const places = new Map<string, number[]>();
  for (const ep of episodes) {
    for (const name of ep.locations) {
      const numbers = places.get(name);
      if (numbers) numbers.push(ep.number);
      else places.set(name, [ep.number]);
    }
  }
  return {
    // Not the start of the first episode: it is worked out from the playtime, and hours played
    // before its first save may have taken weeks.
    startMs: episodes[0].saves[0].realTimeMs,
    endMs: last.endRealMs,
    // The game's own counter may run on from another run of the playthrough: the sum, not the counter.
    ...(durations.length > 0 ? { playtimeSec: durations.reduce((sum, sec) => sum + sec, 0) } : {}),
    unknownPlaytimeCount: episodes.length - durations.length,
    hasLevels: episodes.some(hasLevel),
    level: last.levelEnd,
    places: [...places].map(([name, numbers]) => ({ name, episodes: numbers })),
  };
}
