/**
 * The sessions played before the oldest save known, worked out from it: the save dates every
 * quest, and lists the scenes and the achievements in the order they came. See
 * docs/stellar-blade.md#sessions-before-the-first-copy.
 */
import { endedAtMs, type RunState, type SavedQuest } from "./saveFile";

/** Two dates further apart than this belong to two sessions. */
const SESSION_GAP_MS = 3 * 60 * 60 * 1000;
/** Quests with a title; the others are the game's own workings. */
const TOLD_QUEST = /^Quest_/;
/** Side quests and requests give their name to their scenes (`Subtitle_Quest_Sub_040_08`). */
const QUEST_IN_SCENE = /Quest_(?:Sub|Request)_\d+/;
/** The scene that ends each main quest; the first of them that was played. */
const LAST_SCENES: Record<string, string[]> = {
  Quest_Epic_01: ["MV_SD20_AfterBruteBattle_End"],
  Quest_Epic_02: ["MV_DED03_TakeoffToXion"],
  Quest_Epic_03: ["Dialogue_Xion01_Phase2_Agit_WithAdam"],
  Quest_Epic_04: ["Dialogue_ATL03_Legacy1End"],
  Quest_Epic_05: ["MV_Xion01_POD_Xion_To_Matrix_Main"],
  Quest_Epic_06: ["MV_ME06_Tachy_Die_Master"],
  Quest_Epic_07: ["MV_Xion01_POD_Xion_To_AYLEntrance_Main"],
  Quest_Epic_08: ["MV_AYL03_Legacy3_After_Main"],
  Quest_Epic_09: ["MV_DED04_Eidos9Arrived", "MV_SE01_Intro_Master"],
  Quest_Epic_10: ["MV_SE11_GorgonShooterModeFinish_Master"],
  Quest_Epic_11: ["MV_Xion01_P5_POD_Xion_To_NEST"],
  Quest_Epic_12: ["MV_Nest_RavenBattle"],
  Quest_Epic_13: ["MV_Nest_SelectFusion_Master"],
  Quest_Epic_Hidden: ["MV_DEDA_TetrapodTakeOff"],
};

export interface PastSession {
  /** The first and the last thing the save dates in it. */
  startMs: number;
  endMs: number;
  /** What the run held at its end, as far as it is known. */
  state: RunState;
}

/** A finished quest, placed in a list by what it left there. */
interface Anchor {
  /** In order; at least one. */
  positions: number[];
  session: number;
}

const lastOf = <T>(items: T[]): T => items[items.length - 1];
const endOf = (anchor: Anchor) => lastOf(anchor.positions);

/**
 * The most anchors that follow the order of the sessions: a scene seen long after its quest,
 * coming back to someone, says nothing of when the others were played.
 */
function inOrder(anchors: Anchor[]): Anchor[] {
  const sorted = [...anchors].sort((a, b) => endOf(a) - endOf(b));
  const longest: { length: number; previous: number }[] = [];
  let best = -1;
  sorted.forEach(({ session }, i) => {
    let previous = -1;
    for (let j = 0; j < i; j++) {
      if (sorted[j].session <= session && (previous < 0 || longest[j].length > longest[previous].length)) previous = j;
    }
    longest.push({ length: previous < 0 ? 1 : longest[previous].length + 1, previous });
    if (best < 0 || longest[i].length > longest[best].length) best = i;
  });
  const kept: Anchor[] = [];
  for (let i = best; i >= 0; i = longest[i].previous) kept.unshift(sorted[i]);
  return kept;
}

/** How much of a list each session reached. What comes between two sessions goes to the later one. */
function reachedBySession(anchors: Anchor[], sessionCount: number): number[] {
  const kept = inOrder(anchors);
  const placed = anchors.map((anchor) => {
    if (kept.includes(anchor)) return { session: anchor.session, at: endOf(anchor) };
    // What it left before the later sessions still counts.
    const limit = Math.min(...kept.filter((k) => k.session > anchor.session).map(endOf));
    return { session: anchor.session, at: lastOf(anchor.positions.filter((position) => position < limit)) ?? -1 };
  });
  let reached = 0;
  return Array.from({ length: sessionCount }, (_, session) => {
    for (const { at } of placed.filter((p) => p.session === session)) reached = Math.max(reached, at + 1);
    return reached;
  });
}

/** Where the scenes of a quest are. */
function scenePositions(quest: string, scenes: string[]): number[] {
  const [last] = (LAST_SCENES[quest] ?? []).filter((scene) => scenes.includes(scene));
  if (last) return [scenes.indexOf(last)];
  return scenes.flatMap((scene, i) => (QUEST_IN_SCENE.exec(scene)?.[0] === quest ? [i] : []));
}

interface DatedSession {
  startMs: number;
  endMs: number;
  quests: SavedQuest[];
}

/**
 * Cut where hours went by without a quest finished, or lost, nor an ending. An ending alone, whose
 * date may be hours early, makes no session: it is told with what came next.
 */
function datedSessions(state: RunState): DatedSession[] {
  const dated: { atMs: number; quest?: SavedQuest }[] = state.quests
    .filter((q) => q.state !== "active" && q.updatedAtMs > 0 && TOLD_QUEST.test(q.id))
    .map((quest) => ({ atMs: quest.updatedAtMs, quest }));
  const endedMs = endedAtMs(state);
  if (endedMs !== undefined) dated.push({ atMs: endedMs });
  const sessions: DatedSession[] = [];
  for (const { atMs, quest } of dated.sort((a, b) => a.atMs - b.atMs)) {
    let session = lastOf(sessions);
    if (!session || atMs - session.endMs > SESSION_GAP_MS) sessions.push((session = { startMs: atMs, endMs: atMs, quests: [] }));
    session.endMs = atMs;
    if (quest) session.quests.push(quest);
  }
  return sessions.filter(({ quests }) => quests.length > 0);
}

/**
 * Oldest first, without the session `state` itself was saved in, at `savedAtMs`. One without
 * anything dated leaves no trace of its own: what was done in it is found in the next one.
 */
export function pastSessions(state: RunState, savedAtMs: number): PastSession[] {
  const all = datedSessions(state);
  const sessions = all.filter(({ endMs }, i) => i < all.length - 1 || savedAtMs - endMs > SESSION_GAP_MS);

  const anchorsIn = (positionsOf: (quest: string) => number[]): Anchor[] =>
    all.flatMap(({ quests }, session) =>
      quests
        .filter((quest) => quest.state === "completed")
        .map((quest) => ({ positions: positionsOf(quest.id), session }))
        .filter(({ positions }) => positions.length > 0),
    );
  const endedMs = endedAtMs(state) ?? Number.POSITIVE_INFINITY;
  const scenesReached = reachedBySession(anchorsIn((quest) => scenePositions(quest, state.scenes)), sessions.length);
  const milestonesReached = reachedBySession(
    anchorsIn((quest) => state.milestones.flatMap((m, i) => (m === `Complete_Quest_${quest}` ? [i] : []))),
    sessions.length,
  );
  return sessions.map(({ startMs, endMs }, i) => ({
    startMs,
    endMs,
    state: {
      quests: sessions.slice(0, i + 1).flatMap(({ quests }) => quests),
      scenes: state.scenes.slice(0, scenesReached[i]),
      milestones: state.milestones.slice(0, milestonesReached[i]),
      camps: [],
      ...(endedMs <= endMs ? { ending: state.ending } : {}),
    },
  }));
}
