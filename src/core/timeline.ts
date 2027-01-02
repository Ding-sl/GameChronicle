/**
 * Turns a character's saves into episodes (one per real-life play session).
 *
 * - Canonical branch: walking back from the latest save, a save is kept only if its
 *   playtime does not exceed the playtime of every later kept save; saves from
 *   abandoned branches (reloaded and played differently) drop out. Games without
 *   playtime give an in-game clock instead (`SaveInfo.gameClockSec`); a save whose clock
 *   could not be read is kept.
 * - Sessions: two consecutive canonical saves belong to the same session when the
 *   real time between them is roughly the playtime between them (without playtime: when
 *   they are less than `SESSION_BREAK_MS` apart).
 * - Dialogue: entries come from the latest canonical history (cumulative); each one
 *   is attributed to the first canonical save whose history already contains it.
 */
import type { CharacterData, Death, DialogueEntry, ProgressItem, Quest, SaveInfo } from "./types";

/** Real time not spent playing between two saves that still counts as one session. */
export const SESSION_BREAK_MS = 20 * 60 * 1000;
/** A session that adds less playtime than this and no dialogue is only a reload. */
export const MIN_EPISODE_PLAYTIME_SEC = 120;

export interface EpisodeSource {
  /** Stable id: file of the session's first save. */
  id: string;
  number: number;
  saves: SaveInfo[];
  startRealMs: number;
  endRealMs: number;
  /** Absent for games without playtime. */
  playtimeStartSec?: number;
  playtimeEndSec?: number;
  /**
   * The game's counter is missing or estimated at one end of the episode: the two values above
   * place it, their difference is not a duration to show.
   */
  isPlaytimeUnknown?: boolean;
  /** Absent for games without levels. */
  levelStart?: number;
  levelEnd?: number;
  /** Distinct locations in save order. */
  locations: string[];
  entries: DialogueEntry[];
  /** Last save before this session (absent for the first one). */
  previousSaveFile?: string;
  /** Quest journal before and after the session, when the game module can read it. */
  journalStart?: Quest[];
  journalEnd?: Quest[];
  /** Progress items that appeared during the session, when the game module records progress. */
  progressNew?: ProgressItem[];
  /** All progress items at the session's last save. */
  progressEnd?: ProgressItem[];
  /** Characters who died during the session, when the game module can tell. */
  deathsNew?: Death[];
  /** All the characters dead at the session's last save. */
  deathsEnd?: Death[];
  /**
   * Part of its material (dialogue, progress, clock of a save) could not be read: it is
   * neither written nor rewritten until it can be.
   */
  isUnreadable?: boolean;
}

/** Time played in an episode by the game's own counter; undefined when it does not tell. */
export function episodePlaytimeSec({ playtimeStartSec, playtimeEndSec, isPlaytimeUnknown }: EpisodeSource): number | undefined {
  if (isPlaytimeUnknown || playtimeStartSec === undefined || playtimeEndSec === undefined) return undefined;
  return playtimeEndSec - playtimeStartSec;
}

/** Playtime, or the in-game clock that stands in for it; undefined when it could not be read. */
const clockOf = (save: SaveInfo) => save.playtimeSec ?? save.gameClockSec;

/** Dialogue accumulates and progress is compared: only the last save of a session counts. */
const isEndUnreadable = (last: SaveInfo) => last.isDialogueUnreadable === true || clockOf(last) === undefined;

export function canonicalChain(saves: SaveInfo[]): SaveInfo[] {
  const sorted = [...saves].sort((a, b) => a.realTimeMs - b.realTimeMs);
  const kept: SaveInfo[] = [];
  let minClock = Number.POSITIVE_INFINITY;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const clock = clockOf(sorted[i]) ?? minClock;
    if (clock <= minClock) {
      kept.push(sorted[i]);
      minClock = clock;
    }
  }
  return kept.reverse();
}

/** The level starts over in a new game of a series: the one before says nothing then. */
function isLevelReset(previous: number | undefined, next: number | undefined): boolean {
  return previous !== undefined && next !== undefined && next < previous;
}

/** Real time between two saves not spent playing (all of it when playtime is unknown). */
function idleMs(prev: SaveInfo, save: SaveInfo): number {
  const playedSec =
    save.playtimeSec !== undefined && prev.playtimeSec !== undefined ? save.playtimeSec - prev.playtimeSec : 0;
  return save.realTimeMs - prev.realTimeMs - playedSec * 1000;
}

export function splitSessions(chain: SaveInfo[]): SaveInfo[][] {
  const sessions: SaveInfo[][] = [];
  for (const save of chain) {
    const current = sessions[sessions.length - 1];
    const prev = current?.[current.length - 1];
    if (current && prev && idleMs(prev, save) <= SESSION_BREAK_MS) current.push(save);
    else sessions.push([save]);
  }
  return sessions;
}

/**
 * `isKnown`: whether the episode of this id has a text or a note. One too short without dialogue is
 * left out; when its dialogue cannot be read, that is taken for granted unless it is known, as the
 * later episodes would otherwise get another number until it can. By default, all of these are kept.
 * `hasText`: whether it has a text. It then waits while its last lines are in doubt, rather than being
 * written again with them.
 */
export function buildEpisodes(
  data: CharacterData,
  isKnown: (id: string) => boolean = () => true,
  hasText: (id: string) => boolean = isKnown,
): EpisodeSource[] {
  const chain = canonicalChain(data.saves);
  const sessions = splitSessions(chain);

  const sessionOfSave = new Map<string, number>();
  sessions.forEach((s, i) => s.forEach((save) => sessionOfSave.set(save.file, i)));

  // First canonical save containing each entry.
  const firstSession = new Map<string, number>();
  for (const save of chain) {
    for (const entry of data.historyBySave.get(save.file) ?? []) {
      if (!firstSession.has(entry.key)) firstSession.set(entry.key, sessionOfSave.get(save.file)!);
    }
  }
  const latestWithHistory = [...chain].reverse().find((s) => data.historyBySave.has(s.file));
  const canonicalEntries = latestWithHistory ? data.historyBySave.get(latestWithHistory.file)! : [];
  const entriesBySession = sessions.map(() => [] as DialogueEntry[]);
  for (const entry of canonicalEntries) {
    entriesBySession[firstSession.get(entry.key) ?? sessions.length - 1].push(entry);
  }
  // Lines given up by loading an older save are missing from the saves that follow. While those cannot
  // be read, nothing tells whether the last lines of the save read instead are.
  const isLatestUnreadable =
    latestWithHistory !== undefined && chain.slice(chain.indexOf(latestWithHistory) + 1).some((s) => s.isDialogueUnreadable);
  const sessionInDoubt = isLatestUnreadable ? entriesBySession.map((entries) => entries.length > 0).lastIndexOf(true) : -1;

  let previousClock = 0;
  let isPreviousClockKnown = !data.isPlaytimeStartUnknown;
  let previousLevel = sessions[0]?.[0]?.level;
  let previousSave: SaveInfo | undefined;
  let isGapUnreadable = false;
  const episodes: EpisodeSource[] = [];
  sessions.forEach((saves, i) => {
    const first = saves[0];
    const last = saves[saves.length - 1];
    const lastClock = clockOf(last) ?? previousClock;
    const isInDoubt = i === sessionInDoubt;
    const isOwnUnreadable = isEndUnreadable(last) || saves.some((s) => clockOf(s) === undefined);
    const isClockSure = isPreviousClockKnown && saves.every((s) => clockOf(s) !== undefined && !s.isPlaytimeEstimated);
    const isReloadOnly =
      lastClock - previousClock < MIN_EPISODE_PLAYTIME_SEC &&
      (entriesBySession[i].length === 0 || isInDoubt) &&
      (!(isOwnUnreadable || isInDoubt) || (isClockSure && !isKnown(first.file)));
    if (isReloadOnly) {
      isGapUnreadable ||= isOwnUnreadable || isInDoubt;
      return;
    }
    // What was not read before the session would look new in it.
    const isUnreadable =
      isOwnUnreadable || (isInDoubt && hasText(first.file)) || isGapUnreadable || (previousSave !== undefined && isEndUnreadable(previousSave));
    isGapUnreadable = false;
    const hasPlaytime = last.playtimeSec !== undefined;
    const isLastClockKnown = clockOf(last) !== undefined && !last.isPlaytimeEstimated;
    episodes.push({
      id: first.file,
      number: episodes.length + 1,
      saves,
      startRealMs: first.realTimeMs - (hasPlaytime ? Math.max(0, (clockOf(first) ?? previousClock) - previousClock) * 1000 : 0),
      endRealMs: last.realTimeMs,
      ...(hasPlaytime ? { playtimeStartSec: previousClock, playtimeEndSec: last.playtimeSec } : {}),
      ...(hasPlaytime && !(isPreviousClockKnown && isLastClockKnown) ? { isPlaytimeUnknown: true } : {}),
      levelStart: isLevelReset(previousLevel, first.level) ? first.level : previousLevel,
      levelEnd: last.level,
      locations: [...new Set(saves.flatMap((s) => (s.location ? [s.location] : [])))],
      entries: entriesBySession[i].sort((a, b) => a.gameTime - b.gameTime),
      previousSaveFile: previousSave?.file,
      ...(isUnreadable ? { isUnreadable } : {}),
    });
    previousClock = lastClock;
    isPreviousClockKnown = isLastClockKnown;
    previousLevel = last.level;
    previousSave = last;
  });
  return episodes;
}
