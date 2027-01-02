/**
 * Which saves can lose their .ess, their dialogue history staying. See docs/skyrim.md#clean-up.
 */
import { canonicalChain, SESSION_BREAK_MS, splitSessions } from "../../timeline";
import type { SaveInfo } from "../../types";
import { parseSaveName } from "./saveFile";

/** Without its .ess, a save's playtime comes from its name, which gives it to the minute. */
const withoutEss = (save: SaveInfo): SaveInfo => ({
  ...save,
  playtimeSec: parseSaveName(save.file)?.playtimeSec ?? save.playtimeSec,
});

/** Whether the timeline keeps both saves, and in the same session. */
const cut = (a: SaveInfo, b: SaveInfo) => splitSessions(canonicalChain([a, b])).map((session) => session.length).join();

/** A save as the timeline compares it, with its .ess or without. */
interface Point {
  save: SaveInfo;
  file: string;
  playedMs: number;
  /** Two saves less than `SESSION_BREAK_MS` apart on it are in the same session. */
  idleMs: number;
  isRounded: boolean;
}

function pointOf(save: SaveInfo, isRounded: boolean): Point {
  const playedMs = (save.playtimeSec ?? 0) * 1000;
  return { save, file: save.file, playedMs, idleMs: save.realTimeMs - playedMs, isRounded };
}

/** Finds, among `points`, those whose `key` is between two values, both included. */
function rangeFinder(points: Point[], key: "playedMs" | "idleMs"): (a: number, b: number) => Point[] {
  const sorted = [...points].sort((x, y) => x[key] - y[key]);
  /** Rank of the first one that is not `isBefore`. */
  const rank = (isBefore: (value: number) => boolean) => {
    let low = 0;
    for (let high = sorted.length; low < high; ) {
      const middle = (low + high) >> 1;
      if (isBefore(sorted[middle][key])) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  return (a, b) => sorted.slice(rank((value) => value < Math.min(a, b)), rank((value) => value <= Math.max(a, b)));
}

/**
 * Those of `candidates` the timeline does without: neither the first nor the last of a session
 * (an episode's id, exact playtime, quests and deaths), nor in the last session, which may go on.
 * Their playtime to the minute must compare as before with that of every other save: the
 * sessions then stay the same, also when an earlier save is played again. Only a save the
 * rounding steps over, in playtime or at the length of a break, may compare otherwise: there
 * are few, where all the pairs of a long playthrough would take minutes.
 */
export function savesWithoutEss(saves: SaveInfo[], candidates: Set<string>): Set<string> {
  const sessions = splitSessions(canonicalChain(saves));
  const lastStartMs = sessions[sessions.length - 1]?.[0].realTimeMs ?? 0;
  const ends = new Set(sessions.flatMap((s) => [s[0].file, s[s.length - 1].file]));
  const points = saves.flatMap((save) => [
    pointOf(save, false),
    ...(candidates.has(save.file) ? [pointOf(withoutEss(save), true)] : []),
  ]);
  const withPlaytime = rangeFinder(points, "playedMs");
  const withIdleTime = rangeFinder(points, "idleMs");
  const removed = new Set<string>();
  for (const save of saves) {
    if (!candidates.has(save.file) || ends.has(save.file) || save.realTimeMs >= lastStartMs) continue;
    // The rounding is that of a playtime read in the .ess.
    if (save.playtimeSec === undefined) continue;
    const rounded = withoutEss(save);
    const [exact, other] = [pointOf(save, false), pointOf(rounded, true)];
    const isSame = (p: Point) =>
      p.file === save.file || (p.isRounded && !removed.has(p.file)) || cut(p.save, save) === cut(p.save, rounded);
    const isSameAt = (breakMs: number) => withIdleTime(exact.idleMs + breakMs, other.idleMs + breakMs).every(isSame);
    if (withPlaytime(exact.playedMs, other.playedMs).every(isSame) && isSameAt(-SESSION_BREAK_MS) && isSameAt(SESSION_BREAK_MS)) {
      removed.add(save.file);
    }
  }
  return removed;
}
