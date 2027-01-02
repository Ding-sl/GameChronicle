/**
 * Mortal Shell II's parties: the runs found in the states of the save slots, and what the
 * timeline needs of each state. See docs/mortal-shell-2.md.
 */
import { canonicalChain, splitSessions } from "../../timeline";
import type { SaveInfo } from "../../types";
import { NOTHING_CARRIED, type Carried } from "./progress";
import type { MortalShellSave } from "./saveFile";

/** Playtime lost since the state before: more than a reload takes back, another game was started. */
const MIN_LOST_PLAYTIME_SEC = 3600;
/** Longer than this after the last state read, the next one is taken for another session. */
const MAX_SAVE_GAP_SEC = 2 * 3600;
/**
 * The ending and the first steps of a New Game+ take less. Above it, the run before may have gone on
 * after its last state read, and what it did then cannot be told from what the New Game+ did.
 */
const MAX_UNSEEN_END_SEC = 15 * 60;

/** A state of a slot, live or backed up. */
export interface FoundSave {
  slot: number;
  /** 0 for the first run, then the number of the New Game+. */
  cycle: number;
  savedAtMs: number;
  path: string;
  /** Missing for a copy that cannot be read, or no longer: its name and folder still place it. */
  save?: MortalShellSave;
  /** The file could not be read, which says nothing of what it holds: the next try may work. */
  isWaiting?: boolean;
}

type ReadSave = FoundSave & { save: MortalShellSave };
const isRead = (found: FoundSave): found is ReadSave => found.save !== undefined;

/** A slot's run: the first one, or a New Game+. */
export interface Partie {
  id: string;
  slot: number;
  /** Number of the game among those started in the slot, from 1. */
  game: number;
  cycle: number;
  /** Oldest first. */
  saves: FoundSave[];
}

/** `slot-0`, then `slot-0-ng1` for its first New Game+; `slot-0-game2` once another game took the slot. */
const partieId = (slot: number, game: number, cycle: number) =>
  `slot-${slot}${game > 1 ? `-game${game}` : ""}${cycle > 0 ? `-ng${cycle}` : ""}`;
/** Folder of the copies of a slot's run: which game it is depends on the other states known. */
export const backupFolder = ({ slot, cycle }: FoundSave) => partieId(slot, 1, cycle);
export const savedAtSec = ({ savedAtMs }: FoundSave) => Math.floor(savedAtMs / 1000);
export const saveId = (found: FoundSave) => `${backupFolder(found)}_${savedAtSec(found)}`;

/** Whether a state comes from another game than the one before it: less playtime, all of it possible since then. */
function isNewGame(save: MortalShellSave, before: MortalShellSave): boolean {
  const lostSec = before.playtimeSec - save.playtimeSec;
  return lostSec >= MIN_LOST_PLAYTIME_SEC && save.playtimeSec * 1000 <= save.savedAtMs - before.savedAtMs;
}

export function partiesOf(states: FoundSave[]): Partie[] {
  const parties = new Map<string, Partie>();
  const lastBySlot = new Map<number, { game: number; save?: MortalShellSave }>();
  for (const found of [...states].sort((a, b) => a.savedAtMs - b.savedAtMs)) {
    const { slot, cycle, save } = found;
    const last = lastBySlot.get(slot) ?? { game: 1 };
    const game = save && last.save && isNewGame(save, last.save) ? last.game + 1 : last.game;
    lastBySlot.set(slot, { game, save: save ?? last.save });
    const id = partieId(slot, game, cycle);
    const partie = parties.get(id) ?? { id, slot, game, cycle, saves: [] };
    partie.saves.push(found);
    parties.set(id, partie);
  }
  return [...parties.values()];
}

const isSameGame = (a: Partie, b: Partie) => a.slot === b.slot && a.game === b.game;

/** The last run known before a New Game+, when there is one. */
function runBefore(parties: Partie[], partie: Partie): Partie | undefined {
  return parties.filter((p) => isSameGame(p, partie) && p.cycle < partie.cycle).sort((a, b) => b.cycle - a.cycle)[0];
}

const inBoth = (a: string[], b: string[]) => a.filter((item) => b.includes(item));

/** What is known of a run once its states are put together. */
export interface Run {
  /** One per state, oldest first. */
  infos: SaveInfo[];
  /** The states that could be read, by id. */
  saves: Map<string, MortalShellSave>;
  /**
   * The story tags known at each of them, without those kept from the run before. The game
   * takes some back later: those of the saves before it, on the way that leads to the last
   * one, are kept.
   */
  storyTags: Map<string, string[]>;
  carried: Carried;
  /** A New Game+ of which the end of the run just before is not known: what it kept cannot be told apart. */
  isStartUnknown: boolean;
  /** A New Game+ whose playtime also has that of the runs before, when their end cannot be read. */
  isPlaytimeStartUnknown: boolean;
  /** Last state of a run that a New Game+ follows. */
  finishedAt?: string;
}

/**
 * Hours played at a state that cannot be read, from the nearest one in time: unknown, they
 * would cut its session in two, and the first part would be told again by itself.
 */
function estimatedPlaytime({ savedAtMs }: FoundSave, saves: ReadSave[]): number | undefined {
  const before = saves.filter((s) => s.savedAtMs <= savedAtMs).pop();
  const after = saves.find((s) => s.savedAtMs > savedAtMs);
  if (!before && !after) return undefined;
  const sinceSec = before ? (savedAtMs - before.savedAtMs) / 1000 : Number.POSITIVE_INFINITY;
  const untilSec = after ? (after.savedAtMs - savedAtMs) / 1000 : Number.POSITIVE_INFINITY;
  const least = before?.save.playtimeSec ?? 0;
  const most = after?.save.playtimeSec ?? Number.POSITIVE_INFINITY;
  // Nothing after it tells how much of a long time was played: none of it.
  if (!after && sinceSec > MAX_SAVE_GAP_SEC) return least;
  return Math.min(most, sinceSec <= untilSec ? least + sinceSec : Math.max(least, most - untilSec));
}

/**
 * While the file of a state cannot be read, its whole session waits: that state may be the
 * only one with a tag the game took back.
 */
function withWaitingSessions(infos: SaveInfo[], waiting: Set<string>): SaveInfo[] {
  const sessions = splitSessions(canonicalChain(infos)).filter((session) => session.some((s) => waiting.has(s.file)));
  const isWaiting = new Set(sessions.flat());
  return infos.map((info) => (isWaiting.has(info) ? { ...info, isDialogueUnreadable: true } : info));
}

export function readRun(parties: Partie[], partie: Partie): Run {
  const read = partie.saves.filter(isRead);
  const before = runBefore(parties, partie);
  /** The newest state, but for those that will never be read. */
  const last = partie.saves.filter((s) => s.save || s.isWaiting).pop();
  // A New Game+ given up to go on with the run before leads to none of the later states, nor does one
  // the player came back from, by loading an older one: the start is, since then, of the least playtime.
  const lastMs = (last ?? partie.saves[0]).savedAtMs;
  const lastBeforeMs = before?.saves.filter((s) => s.savedAtMs < lastMs).pop()?.savedAtMs ?? 0;
  const sinceThen = read.filter((s) => s.savedAtMs > lastBeforeMs);
  const start = [...(sinceThen.length > 0 ? sinceThen : read)].sort((a, b) => a.save.playtimeSec - b.save.playtimeSec)[0];
  const atStart = start?.save;
  const startSec = atStart?.playtimeSec ?? 0;
  const end = before?.saves
    .filter(isRead)
    .filter((s) => start !== undefined && s.savedAtMs < start.savedAtMs && s.save.playtimeSec <= startSec)
    .pop();
  const atEnd = end?.save;
  const carried: Carried =
    atEnd && atStart
      ? {
          storyTags: inBoth(atStart.storyTags, atEnd.storyTags),
          places: inBoth(atStart.places, atEnd.places),
          cleansedPlaces: inBoth(atStart.cleansedPlaces, atEnd.cleansedPlaces),
          equipment: inBoth(atStart.equipment, atEnd.equipment),
          memories: inBoth(atStart.memories, atEnd.memories),
          deaths: atEnd.deaths,
        }
      : NOTHING_CARRIED;

  // What was kept is told by the end of the run before and the start of this one: both must be read,
  // and a later state of that run may be its end, unless it is from after that start.
  const mayBeEnd = (before?.saves.slice(end ? before.saves.indexOf(end) : 0) ?? []).filter(
    (s) => start !== undefined && s.savedAtMs < start.savedAtMs,
  );
  // The first state since then, read or not: without it, a later one is taken for the start.
  const firstSince = partie.saves.find((s) => s.savedAtMs > lastBeforeMs) ?? partie.saves[0];
  const isStartWaiting = firstSince.isWaiting || mayBeEnd.some((s) => s.isWaiting);
  const playedBefore = atEnd?.playtimeSec ?? 0;
  const infos = partie.saves.map((found): SaveInfo => {
    const playtimeSec = found.save?.playtimeSec ?? estimatedPlaytime(found, read);
    return {
      file: saveId(found),
      realTimeMs: found.savedAtMs,
      playtimeSec: playtimeSec === undefined ? undefined : Math.max(0, playtimeSec - playedBefore),
      ...(found.save ? {} : { isPlaytimeEstimated: true }),
      level: found.save?.level,
      ...(!found.save || isStartWaiting ? { isDialogueUnreadable: true } : {}),
    };
  });

  const storyTags = new Map(read.map((s) => [saveId(s), s.save.storyTags.filter((t) => !carried.storyTags.includes(t))]));
  let known: string[] = [];
  for (const { file } of canonicalChain(infos)) {
    const own = storyTags.get(file);
    if (!own) continue;
    known = [...new Set([...known, ...own])];
    storyTags.set(file, known);
  }

  const isEndUnseen = atEnd === undefined || startSec - atEnd.playtimeSec > MAX_UNSEEN_END_SEC;
  const isStartUnknown = partie.cycle > 0 && (before?.cycle !== partie.cycle - 1 || isEndUnseen);
  const isFinished = parties.some((p) => isSameGame(p, partie) && p.cycle > partie.cycle);
  return {
    infos: withWaitingSessions(infos, new Set(partie.saves.filter((s) => s.isWaiting).map(saveId))),
    saves: new Map(read.map((s) => [saveId(s), s.save])),
    storyTags,
    carried,
    isStartUnknown,
    isPlaytimeStartUnknown: isStartUnknown || mayBeEnd.some((s) => !s.save),
    ...(isFinished && last?.save ? { finishedAt: saveId(last) } : {}),
  };
}
