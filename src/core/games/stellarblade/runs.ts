/**
 * The runs found in Stellar Blade's saves, each with its states in order: the saves themselves,
 * the end the game keeps of a run once its New Game+ has begun, and the sessions played before
 * the oldest save known. See docs/stellar-blade.md#runs.
 */
import { MIN_EPISODE_PLAYTIME_SEC, SESSION_BREAK_MS } from "../../timeline";
import type { SaveInfo } from "../../types";
import { pastSessions, SESSION_GAP_MS } from "./pastSessions";
import { withoutCarried, type RunState, type StellarBladeSave } from "./saveFile";

/** A state of a run, real or worked out. */
export interface RunPoint {
  info: Pick<SaveInfo, "file" | "realTimeMs" | "playtimeSec" | "gameClockSec">;
  state: RunState;
}

export interface Run {
  id: string;
  cycle: number;
  /** Oldest first. */
  points: RunPoint[];
  /** Saves of its own, not counting what was worked out. */
  saveCount: number;
  /** Camps found before the oldest save known: when is lost. */
  undatedCamps: ReadonlySet<string>;
}

/** Just enough for an episode of its own: the playtime of these states is not known. */
const CLOCK_STEP_SEC = MIN_EPISODE_PLAYTIME_SEC + 1;

export const runId = (save: StellarBladeSave) => `run-${save.run}`;
const inSeconds = (ms: number) => Math.floor(ms / 1000);

interface SavedRun {
  cycle: number;
  saves: StellarBladeSave[];
}

function savedRuns(saves: StellarBladeSave[]): SavedRun[] {
  const runs = new Map<number, SavedRun>();
  for (const save of [...saves].sort((a, b) => a.savedAtMs - b.savedAtMs)) {
    const run = runs.get(save.run) ?? { cycle: save.cycle, saves: [] };
    if (!run.saves.some((s) => s.savedAtMs === save.savedAtMs)) run.saves.push(save);
    runs.set(save.run, run);
  }
  return [...runs.values()];
}

const lastOf = <T>(items: T[]): T => items[items.length - 1];

/** Whether a run ended as `end`: no two runs complete a quest at the same moment. */
function endsAs({ saves }: SavedRun, end: RunState): boolean {
  const known = new Map(end.quests.map((q) => [q.id, q.updatedAtMs]));
  return lastOf(saves).state.quests.some((q) => q.state === "completed" && known.get(q.id) === q.updatedAtMs);
}

/** The run a New Game+ came from, when some of its saves are known. */
function runBefore(runs: SavedRun[], { cycle, saves: [first] }: SavedRun): SavedRun | undefined {
  const { before } = first;
  if (!before) return undefined;
  return runs
    .filter((r) => r.cycle === cycle - 1 && lastOf(r.saves).savedAtMs <= first.savedAtMs && endsAs(r, before))
    .sort((a, b) => lastOf(b.saves).savedAtMs - lastOf(a.saves).savedAtMs)[0];
}

/**
 * The game counts the time played from the first run on: what to take off for this one. It is
 * at least what the last save of the run before had, and, of a run begun shortly before its
 * first save, all but the time since it began.
 */
function playtimeBefore({ cycle, saves: [first] }: SavedRun, before: SavedRun | undefined): number | undefined {
  if (cycle === 0) return 0;
  const known = before ? [lastOf(before.saves).playtimeSec] : [];
  const sinceStartMs = first.savedAtMs - first.startedAtMs;
  if (sinceStartMs >= 0 && sinceStartMs <= SESSION_GAP_MS) known.push(first.playtimeSec - inSeconds(sinceStartMs));
  return known.length > 0 ? Math.max(0, ...known) : undefined;
}

/** Adds the sessions before the first point; the playtime then says nothing of that point's session. */
function withPast(id: string, points: RunPoint[]): Pick<Run, "points" | "undatedCamps"> {
  const [first] = points;
  const past = pastSessions(first.state, first.info.realTimeMs);
  if (past.length === 0) return { points, undatedCamps: new Set() };
  const clock = first.info.playtimeSec ?? first.info.gameClockSec ?? 0;
  const isNextSession = ({ info }: RunPoint, i: number) => i > 0 && info.realTimeMs - points[i - 1].info.realTimeMs > SESSION_BREAK_MS;
  const nextSession = points.findIndex(isNextSession);
  const known = points.map((point, i): RunPoint => {
    if (nextSession >= 0 && i >= nextSession) return point;
    const { playtimeSec, ...info } = point.info;
    return { ...point, info: { ...info, gameClockSec: playtimeSec ?? info.gameClockSec } };
  });
  const worked = past.map(({ startMs, endMs, state }, i): RunPoint => ({
    info: {
      file: `${id}_${inSeconds(startMs)}`,
      realTimeMs: endMs,
      gameClockSec: Math.max(i + 1, clock - (past.length - i) * CLOCK_STEP_SEC),
    },
    state,
  }));
  return { points: [...worked, ...known], undatedCamps: new Set(first.state.camps) };
}

function savePoints(run: SavedRun, before: SavedRun | undefined): RunPoint[] {
  const id = runId(run.saves[0]);
  const offset = playtimeBefore(run, before);
  return run.saves.map(({ savedAtMs, playtimeSec, state }) => ({
    info: {
      file: `${id}_${inSeconds(savedAtMs)}`,
      realTimeMs: savedAtMs,
      ...(offset === undefined ? { gameClockSec: playtimeSec } : { playtimeSec: Math.max(0, playtimeSec - offset) }),
    },
    state,
  }));
}

/** Whether a run went on after `last`, its last save. */
function hasMore(end: RunState, last: RunState): boolean {
  const added = (now: string[], then: string[]) => now.some((name) => !then.includes(name));
  const settled = ({ quests }: RunState) => quests.filter((q) => q.state !== "active").map((q) => q.id);
  return (
    added(end.scenes, last.scenes) ||
    added(end.milestones, last.milestones) ||
    added(end.camps, last.camps) ||
    added(settled(end), settled(last)) ||
    (end.ending !== undefined && end.ending.id !== last.ending?.id)
  );
}

/** How a run ended, from the New Game+ that followed: after its last save, when some are known. */
function endPoint(id: string, state: RunState, clock: number, last?: RunPoint["info"]): RunPoint {
  const endedMs = Math.max(last?.realTimeMs ?? 0, state.ending?.atMs ?? 0, ...state.quests.map((q) => q.updatedAtMs));
  // Of the session of the last save, what is known of its playtime stays true.
  const isSameSession = last !== undefined && endedMs - last.realTimeMs <= SESSION_BREAK_MS;
  const time = isSameSession ? { playtimeSec: last.playtimeSec, gameClockSec: last.gameClockSec } : { gameClockSec: clock };
  return { info: { file: `${id}_${inSeconds(endedMs)}-end`, realTimeMs: endedMs, ...time }, state };
}

export function runsOf(saves: StellarBladeSave[]): Run[] {
  const saved = savedRuns(saves);
  const ends = new Map<SavedRun, StellarBladeSave>();
  const runs: Run[] = [];
  for (const next of saved) {
    const [first] = next.saves;
    if (!first.before) continue;
    const before = runBefore(saved, next);
    if (before) ends.set(before, first);
    // Of a New Game+ known only by its end, what the run before it did cannot be told apart.
    else if (next.cycle === 1) {
      const id = `${runId(first)}-before`;
      runs.push({ id, cycle: 0, saveCount: 0, ...withPast(id, [endPoint(id, first.before, first.playtimeSec)]) });
    }
  }
  for (const run of saved) {
    const id = runId(run.saves[0]);
    const points = savePoints(run, runBefore(saved, run));
    const next = ends.get(run);
    const end = next?.before && withoutCarried(next.before, run.saves[0].before);
    const { info, state } = lastOf(points);
    if (end && hasMore(end, state)) points.push(endPoint(id, end, (info.playtimeSec ?? info.gameClockSec ?? 0) + CLOCK_STEP_SEC, info));
    runs.push({ id, cycle: run.cycle, saveCount: run.saves.length, ...withPast(id, points) });
  }
  return runs;
}
