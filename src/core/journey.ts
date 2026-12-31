/**
 * The playthrough seen as a whole, from what each episode already holds: nothing more is
 * read. Only what the saves say: a duration they do not give is counted as missing, never
 * guessed, and the places are those where the game set each save.
 */
import type { EpisodeSource } from "./timeline";

export interface JourneyPlace {
  name: string;
  /** Numbers of the episodes with a save there, oldest first. */
  episodes: number[];
}

export interface Journey {
  /** First and last save told. */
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

export function episodePlaytimeSec({ playtimeStartSec, playtimeEndSec }: EpisodeSource): number | undefined {
  return playtimeStartSec === undefined || playtimeEndSec === undefined ? undefined : playtimeEndSec - playtimeStartSec;
}

/** Null when there is nothing to add to the episodes: neither playtime, level nor place in any of them. */
export function journeyOf(episodes: EpisodeSource[]): Journey | null {
  const last = episodes[episodes.length - 1];
  if (!last) return null;
  const durations = episodes.map(episodePlaytimeSec).filter((sec) => sec !== undefined);
  const hasLevels = episodes.some((ep) => ep.levelEnd !== undefined);
  const places = new Map<string, number[]>();
  for (const ep of episodes) {
    for (const name of ep.locations) places.set(name, [...(places.get(name) ?? []), ep.number]);
  }
  if (durations.length === 0 && !hasLevels && places.size === 0) return null;
  return {
    // Not the start of the first episode: it is worked out from the playtime, and hours played
    // before the first save known may have taken weeks.
    startMs: episodes[0].saves[0].realTimeMs,
    endMs: last.endRealMs,
    // The game's own counter may run on from another run of the playthrough: the sum, not the counter.
    ...(durations.length > 0 ? { playtimeSec: durations.reduce((sum, sec) => sum + sec, 0) } : {}),
    unknownPlaytimeCount: episodes.length - durations.length,
    hasLevels,
    level: last.levelEnd,
    places: [...places].map(([name, numbers]) => ({ name, episodes: numbers })),
  };
}
