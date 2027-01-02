/**
 * The runs found in Stellar Blade's saves, each with its states in order: the saves themselves,
 * the end the game keeps of a run once its New Game+ has begun, and the sessions played before
 * the oldest save known. See docs/stellar-blade.md#runs.
 */
import { canonicalChain, MIN_EPISODE_PLAYTIME_SEC, SESSION_BREAK_MS, splitSessions } from "../../timeline";
import type { SaveInfo } from "../../types";
import { pastSessions } from "./pastSessions";
import { endedAtMs, withoutCarried, type RunState, type StellarBladeSave } from "./saveFile";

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
  /** The runs whose saves it was read from: itself, and every New Game+ that followed. */
  readFrom: string[];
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

/**
 * Whether a run ended as `end`: no two runs complete a quest at the same moment. One without a date
 * says nothing. Any save will do: the last one may be of a way the player gave up.
 */
function endsAs({ saves }: SavedRun, end: RunState): boolean {
  const known = new Map(end.quests.map((q) => [q.id, q.updatedAtMs]));
  const isShared = (q: RunState["quests"][number]) => q.state === "completed" && q.updatedAtMs > 0 && known.get(q.id) === q.updatedAtMs;
  return saves.some((s) => s.state.quests.some(isShared));
}

/** The run a New Game+ came from, when some of its saves are known. */
function runBefore(runs: SavedRun[], { cycle, saves: [first] }: SavedRun): SavedRun | undefined {
  const { before } = first;
  if (!before) return undefined;
  return runs
    .filter((r) => r.cycle === cycle - 1 && lastOf(r.saves).savedAtMs <= first.savedAtMs && endsAs(r, before))
    .sort((a, b) => lastOf(b.saves).savedAtMs - lastOf(a.saves).savedAtMs)[0];
}

/** The time played by then, in this run and those before it. */
const clockOf = ({ playtimeSec, gameClockSec }: RunPoint["info"]) => playtimeSec ?? gameClockSec ?? 0;

/**
 * Takes the playtime off the first session: when it began is not known. The timeline then only has
 * the dates to tell that two saves far apart are of one session: the state of the first is
 * repeated between them.
 */
function withoutFirstPlaytime(points: RunPoint[]): RunPoint[] {
  const [session] = splitSessions(points.map((p) => p.info));
  const hidden = points.slice(0, session.length).flatMap(({ info, state }, at): RunPoint[] => {
    const { file, realTimeMs } = info;
    const next = session[at + 1];
    const repeats = next ? Math.ceil((next.realTimeMs - realTimeMs) / SESSION_BREAK_MS) - 1 : 0;
    return Array.from({ length: Math.max(0, repeats) + 1 }, (_, i) => ({
      info: { file: i > 0 ? `${file}+${i}` : file, realTimeMs: realTimeMs + i * SESSION_BREAK_MS, gameClockSec: clockOf(info) },
      state,
    }));
  });
  return [...hidden, ...points.slice(session.length)];
}

/**
 * Adds the sessions before the first point, once the states the player came back from by loading
 * an older one are left out: they say nothing of what led to the others. The playtime of that
 * point's session is known in a first run without any: the save counts it from the first run on,
 * and does not say where a New Game+ began.
 */
function withPast(id: string, cycle: number, all: RunPoint[]): Pick<Run, "points" | "undatedCamps"> {
  const kept = new Set(canonicalChain(all.map((p) => p.info)).map((info) => info.file));
  const points = all.filter((p) => kept.has(p.info.file));
  const [first] = points;
  const past = pastSessions(first.state, first.info.realTimeMs);
  if (past.length === 0) return { points: cycle > 0 ? withoutFirstPlaytime(points) : points, undatedCamps: new Set() };
  const clock = clockOf(first.info);
  const worked = past.map(({ startMs, endMs, state }, i): RunPoint => ({
    info: {
      file: `${id}_${inSeconds(startMs)}`,
      realTimeMs: endMs,
      gameClockSec: Math.max(i + 1, clock - (past.length - i) * CLOCK_STEP_SEC),
    },
    state,
  }));
  return { points: [...worked, ...withoutFirstPlaytime(points)], undatedCamps: new Set(first.state.camps) };
}

const savePoints = (id: string, { saves }: SavedRun): RunPoint[] =>
  saves.map(({ savedAtMs, playtimeSec, state }) => ({ info: { file: `${id}_${inSeconds(savedAtMs)}`, realTimeMs: savedAtMs, playtimeSec }, state }));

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
  const endedMs = Math.max(last?.realTimeMs ?? 0, endedAtMs(state) ?? 0, ...state.quests.map((q) => q.updatedAtMs));
  // Of the session of the last save, what is known of its playtime stays true.
  const isSameSession = last !== undefined && endedMs - last.realTimeMs <= SESSION_BREAK_MS;
  const time = isSameSession ? { playtimeSec: last.playtimeSec, gameClockSec: last.gameClockSec } : { gameClockSec: clock };
  return { info: { file: `${id}_${inSeconds(endedMs)}-end`, realTimeMs: endedMs, ...time }, state };
}

/** Every New Game+ that followed a run, in order. */
function runsAfter(run: SavedRun, nextOf: Map<SavedRun, SavedRun>): SavedRun[] {
  const next = nextOf.get(run);
  return next ? [next, ...runsAfter(next, nextOf)] : [];
}

export function runsOf(saves: StellarBladeSave[]): Run[] {
  const saved = savedRuns(saves);
  const nextOf = new Map<SavedRun, SavedRun>();
  const runs: Run[] = [];
  for (const next of saved) {
    const [first] = next.saves;
    if (!first.before) continue;
    const before = runBefore(saved, next);
    if (before) nextOf.set(before, next);
    // Of a New Game+ known only by its end, what the run before it did cannot be told apart.
    else if (next.cycle === 1) {
      const id = `${runId(first)}-before`;
      runs.push({ id, cycle: 0, saveCount: 0, readFrom: [runId(first)], ...withPast(id, 0, [endPoint(id, first.before, first.playtimeSec)]) });
    }
  }
  for (const run of saved) {
    const id = runId(run.saves[0]);
    const after = runsAfter(run, nextOf);
    // The playtime goes on from one run to the next: a save that tells more than those that
    // followed was left behind by loading an older one.
    const limit = Math.min(...after.flatMap((r) => r.saves.map((s) => s.playtimeSec)));
    const points = savePoints(id, run).filter((p) => clockOf(p.info) <= limit);
    const next = after[0]?.saves[0];
    const end = next?.before && withoutCarried(next.before, run.saves[0].before);
    const last = points.length > 0 ? lastOf(points) : undefined;
    if (end && !last) points.push(endPoint(id, end, limit));
    else if (end && last && hasMore(end, last.state)) points.push(endPoint(id, end, clockOf(last.info) + CLOCK_STEP_SEC, last.info));
    const readFrom = [run, ...after].map((r) => runId(r.saves[0]));
    runs.push({ id, cycle: run.cycle, saveCount: run.saves.length, readFrom, ...withPast(id, run.cycle, points) });
  }
  return runs;
}
