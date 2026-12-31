/**
 * The conversations of a playthrough. Each save only keeps the last hundred, so they are put
 * together from one save to the next; and the saves the story can do without are told from the
 * others. See docs/baldurs-gate-3.md#saves-copied.
 */
import { canonicalChain, splitSessions } from "../../timeline";
import type { SaveInfo } from "../../types";

/** The hours played are kept in whole minutes: what is told from them is off by one at most. */
const MINUTE_SEC = 60;

/** What tells one line of a conversation from another. The names in it may change from a save to the next. */
interface LoggedText {
  textId: string;
  roll?: { isSuccess: boolean };
}

/** One conversation of a save's log. */
export interface Logged {
  key: string;
  /** On the game's clock, which starts over now and then. */
  clockSec: number;
  /** Only the first ones when the save was made meanwhile. */
  lines: readonly LoggedText[];
}

/**
 * How many lines two versions of a conversation have in common, from its beginning. Loading a save
 * made during one and answering otherwise gives another version, under the same key.
 */
export function sharedLines(a: readonly LoggedText[], b: readonly LoggedText[]): number {
  const different = a.findIndex((line, i) => line.textId !== b[i]?.textId || line.roll?.isSuccess !== b[i].roll?.isSuccess);
  return different < 0 ? a.length : different;
}

const isSameConversation = (a: Logged, b: Logged) =>
  a.key === b.key && a.lines.length === b.lines.length && sharedLines(a.lines, b.lines) === a.lines.length;

/** What the log of a save says, and when. */
export interface SaveLog<D extends Logged = Logged> {
  /** Hours played: unlike the game's clock, they only go forward. */
  playtimeSec: number;
  clockSec: number;
  log: D[];
}

/** A conversation, placed on the hours played. */
export interface Told<D extends Logged = Logged> {
  dialogue: D;
  atSec: number;
  /** Hours played when the clock it is dated from stood at zero. */
  clockStartSec: number;
}

/** The conversations up to a save, oldest first. */
export type History<D extends Logged = Logged> = readonly Told<D>[];

/**
 * The history up to `save`, from the one up to the save before it. What the save before holds
 * and this one does not has either left its log, being older than all it holds, or has not
 * happened: the player went back to an earlier save and played on from there.
 */
export function followHistory<D extends Logged>(before: History<D>, save: SaveLog<D>): History<D> {
  const ownStart = save.playtimeSec - save.clockSec;
  const known = before[before.length - 1]?.clockStartSec;
  const isSameClock = known !== undefined && Math.abs(known - ownStart) < 2 * MINUTE_SEC;
  const clockStartSec = isSameClock ? known : ownStart;
  const own = save.log.map((dialogue) => ({ dialogue, atSec: clockStartSec + dialogue.clockSec, clockStartSec }));
  const ownKeys = new Set(save.log.map((d) => d.key));
  const startSec = own.length > 0 ? own[0].atSec : save.playtimeSec;
  const isOlder = (told: Told<D>) =>
    told.clockStartSec === clockStartSec ? told.atSec < startSec : told.atSec <= startSec + MINUTE_SEC;
  return [...before.filter((told) => !ownKeys.has(told.dialogue.key) && isOlder(told)), ...own];
}

/**
 * Whether the log of `next` goes back to the last conversation of `before`: then nothing was said
 * between the two that `next` does not have.
 */
export function isUnbroken(before: History, next: SaveLog): boolean {
  const last = before[before.length - 1];
  return last !== undefined && next.log.some((dialogue) => dialogue.key === last.dialogue.key);
}

/** A save as the choice of those to copy sees it. */
export interface CandidateSave extends SaveLog {
  info: SaveInfo;
  /** Where the player stood; undefined for no place in particular. */
  place?: string;
  /** Already copied: it stays in the story. */
  isCopied: boolean;
}

/**
 * The saves the story needs: those copied, and those without which it would not be the same.
 * One that is left out may be erased by the game at any time, which must change nothing to an
 * episode already written: the sessions, the conversations and the places seen for the first
 * time stay as they are without it.
 */
export function neededSaves(saves: CandidateSave[]): Set<SaveInfo> {
  const needed = new Set<SaveInfo>();
  const byInfo = new Map(saves.map((s) => [s.info, s]));
  let rest = saves.map((s) => s.info);
  while (rest.length > 0) {
    const chain = canonicalChain(rest);
    for (const info of neededInChain(chain.map((s) => byInfo.get(s)!), rest)) needed.add(info);
    // The saves of an abandoned branch: the player may still go back to it.
    const isInChain = new Set(chain);
    rest = rest.filter((s) => !isInChain.has(s));
  }
  return needed;
}

function neededInChain(chain: CandidateSave[], all: SaveInfo[]): SaveInfo[] {
  const sessionOf = new Map(splitSessions(chain.map((s) => s.info)).flatMap((saves, i) => saves.map((s) => [s, i] as const)));
  const needed: SaveInfo[] = [];
  const places = new Set<string | undefined>([undefined]);
  let history: History = [];
  chain.forEach((save, i) => {
    const next = chain[i + 1];
    const before: SaveInfo | undefined = needed[needed.length - 1];
    const isLeftOut =
      !save.isCopied &&
      next !== undefined &&
      sessionOf.get(next.info) === sessionOf.get(save.info) &&
      (!before || isSameSession(before, next.info) === (sessionOf.get(before) === sessionOf.get(save.info))) &&
      !hidesAbandoned(save.info, next.info, all) &&
      (places.has(save.place) || save.place === next.place) &&
      isSameHistory(followHistory(history, next), followHistory(followHistory(history, save), next));
    if (isLeftOut) return;
    needed.push(save.info);
    places.add(save.place);
    history = followHistory(history, save);
  });
  return needed;
}

/** Whether two saves still belong to the same session once nothing is left between them. */
const isSameSession = (before: SaveInfo, after: SaveInfo) => splitSessions([before, after]).length === 1;

/** Whether `save` is what tells that another one before it belongs to an abandoned branch. */
const hidesAbandoned = (save: SaveInfo, next: SaveInfo, all: SaveInfo[]) =>
  all.some(
    (s) => s.realTimeMs < save.realTimeMs && s.playtimeSec! > save.playtimeSec! && s.playtimeSec! <= next.playtimeSec!,
  );

const isSameHistory = (a: History, b: History) =>
  a.length === b.length && a.every(({ dialogue }, i) => isSameConversation(dialogue, b[i].dialogue));
