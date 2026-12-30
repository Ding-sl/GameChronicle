/**
 * The sessions played before the oldest save known, worked out from it: the save dates every
 * quest, and lists the scenes and the achievements in the order they came. See
 * docs/stellar-blade.md#sessions-before-the-first-copy.
 */
import type { RunState, SavedQuest } from "./saveFile";

/** Two quests finished further apart than this belong to two sessions. */
export const SESSION_GAP_MS = 3 * 60 * 60 * 1000;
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
  /** When its first and last quests were finished. */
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

function questSessions(quests: SavedQuest[]): SavedQuest[][] {
  const finished = quests
    .filter((q) => q.state === "completed" && q.updatedAtMs > 0 && TOLD_QUEST.test(q.id))
    .sort((a, b) => a.updatedAtMs - b.updatedAtMs);
  const sessions: SavedQuest[][] = [];
  let previousMs = Number.NEGATIVE_INFINITY;
  for (const quest of finished) {
    if (quest.updatedAtMs - previousMs > SESSION_GAP_MS) sessions.push([]);
    lastOf(sessions).push(quest);
    previousMs = quest.updatedAtMs;
  }
  return sessions;
}

const lastMs = (session: SavedQuest[]) => lastOf(session).updatedAtMs;

/**
 * Oldest first, without the session `state` itself was saved in, at `savedAtMs`. One without a
 * finished quest leaves no date: what was done in it is found in the next one.
 */
export function pastSessions(state: RunState, savedAtMs: number): PastSession[] {
  const sessions = questSessions(state.quests);
  const last = lastOf(sessions);
  if (last && savedAtMs - lastMs(last) <= SESSION_GAP_MS) sessions.pop();

  const anchorsIn = (positionsOf: (quest: string) => number[]): Anchor[] =>
    questSessions(state.quests).flatMap((quests, session) =>
      quests.map((quest) => ({ positions: positionsOf(quest.id), session })).filter(({ positions }) => positions.length > 0),
    );
  const scenesReached = reachedBySession(anchorsIn((quest) => scenePositions(quest, state.scenes)), sessions.length);
  const milestonesReached = reachedBySession(
    anchorsIn((quest) => state.milestones.flatMap((m, i) => (m === `Complete_Quest_${quest}` ? [i] : []))),
    sessions.length,
  );
  return sessions.map((quests, i) => ({
    startMs: quests[0].updatedAtMs,
    endMs: lastMs(quests),
    state: {
      quests: sessions.slice(0, i + 1).flat(),
      scenes: state.scenes.slice(0, scenesReached[i]),
      milestones: state.milestones.slice(0, milestonesReached[i]),
      camps: [],
    },
  }));
}
