/**
 * From a save to what the chronicle tells: the journal's missions, the choices and the
 * squad, what kind of Shepard it is. See docs/mass-effect.md.
 */
import type { ProgressItem, Quest } from "../../types";
import { storyEvents } from "./events";
import type { QuestMap } from "./gameData";
import type { QuestDefinition, QuestTask } from "./questMap";
import { hasFlag, type GameNumber, type MassEffectSave, type QuestProgress } from "./saveFile";
import type { TalkTable } from "./talk";

export const GAME_TITLE: Record<GameNumber, string> = {
  1: "Mass Effect",
  2: "Mass Effect 2",
  3: "Mass Effect 3",
};

/** Assignments told like missions: large stories that the games file as secondary. */
const PROMOTED: Record<GameNumber, ReadonlySet<number>> = {
  // The asteroid X57, the squad's own stories, what can be done for them on Virmire.
  1: new Set([17686, 7501, 9403, 9223, 4951, 4952]),
  // Arrival, Firewalker, the Normandy's wreck, Overlord.
  2: new Set([19564, 11030, 11239, 11826, 16864, 17403, 17228, 17693, 17700, 18316, 18447]),
  // Grissom Academy, Tuchanka's bomb, the rachni, Koris, the geth consensus, the
  // Ardat-Yakshi monastery, the scientists who left Cerberus.
  3: new Set([59919, 59920, 59924, 59925, 59926, 59927, 59928]),
};
/** Filed as missions without being any. */
const DEMOTED: Record<GameNumber, ReadonlySet<number>> = {
  1: new Set(),
  2: new Set(),
  3: new Set([
    // Errands on the Citadel, then the arena's challenges.
    63620, 63623, 71003, 71004, 71005, 71006, 71007, 71008, 71009, 71010, 71011, 71012,
    // Errands of the mod Expanded Galaxy.
    94501, 94502, 94503, 94504, 94505, 94506, 94507, 94508, 94509, 94510, 94511, 94513, 94514, 94516,
    94701, 94702, 94703, 94704, 94705, 94706,
  ]),
};

/** What a game's saves are read with. */
export interface GameData {
  quests: QuestMap;
  texts: TalkTable;
}

/** A mission of the journal, with what the save says of it. */
interface Mission {
  id: string;
  name: string;
  definition: QuestDefinition;
  tasks: QuestTask[];
  /** Indexes of `tasks` in the definition. */
  taskIndexes: number[];
  /** Indexes of the goals reached, in order; at least the first one. */
  goals: number[];
  /** Mass Effect 3: the goal under way. */
  goal?: number;
  isCompleted: boolean;
}

function reachedGoals(definition: QuestDefinition, progress: QuestProgress, save: MassEffectSave): number[] {
  const reached = definition.goals
    .map((goal, i) => ({ goal, i }))
    .filter(({ goal, i }) => i === progress.goal || (goal.flag > 0 && hasFlag(save.plot, goal.flag)))
    .map(({ i }) => i);
  return reached.length > 0 ? reached : definition.goals.length > 0 ? [0] : [];
}

/** The missions of a save's journal, in its order; those without a name are left out. */
function missions(save: MassEffectSave, { quests, texts }: GameData): Mission[] {
  const found: Mission[] = [];
  for (const [id, progress] of save.quests) {
    const definition = quests.get(id);
    if (!definition) continue;
    const isMission = (definition.isMission || PROMOTED[save.game].has(id)) && !DEMOTED[save.game].has(id);
    const goals = reachedGoals(definition, progress, save);
    const titled = definition.goals[progress.goal ?? goals[goals.length - 1]] ?? definition.goals[0];
    const name = titled && texts(titled.name);
    if (!isMission || !name) continue;
    const taskIndexes = progress.tasks.filter((i) => definition.tasks[i] !== undefined);
    const tasks = taskIndexes.map((i) => definition.tasks[i]);
    found.push({
      id: `me${save.game}:${id}`,
      name,
      definition,
      tasks,
      taskIndexes,
      goals,
      goal: progress.goal,
      isCompleted: tasks.some((t) => t.isFinal),
    });
  }
  return found;
}

/** What the journal asks for: the last step reached, or the goal under way. */
function currentObjective(mission: Mission, texts: TalkTable): string | undefined {
  const goal = mission.goal === undefined ? undefined : mission.definition.goals[mission.goal];
  if (goal) return texts(goal.text);
  const steps = mission.tasks.filter((t) => !t.isFinal);
  const last = steps[steps.length - 1];
  return last && texts(last.name);
}

export function journalOf(save: MassEffectSave, data: GameData): Quest[] {
  return missions(save, data).map((mission) => {
    const objective = mission.isCompleted ? undefined : currentObjective(mission, data.texts);
    return {
      id: mission.id,
      name: mission.name,
      status: mission.isCompleted ? "completed" : "active",
      objectives: objective && objective !== mission.name ? [objective] : [],
    };
  });
}

function missionItems(mission: Mission, texts: TalkTable): ProgressItem[] {
  const items: ProgressItem[] = [];
  for (const i of mission.goals) {
    const { name, text } = mission.definition.goals[i];
    items.push({
      id: `${mission.id}:g${i}`,
      text: `${i === 0 ? "Mission" : "Mission update"}: ${texts(name) ?? mission.name}`,
      detail: texts(text),
    });
  }
  mission.tasks.forEach((task, i) => {
    const name = texts(task.name);
    const detail = texts(task.text);
    if (!task.isFinal && (name || detail)) {
      items.push({
        id: `${mission.id}:t${mission.taskIndexes[i]}`,
        text: `Objective given in the mission "${mission.name}"${name && name !== mission.name ? `: ${name}` : ""}`,
        detail,
      });
    }
  });
  if (mission.isCompleted) {
    const ending = mission.tasks.find((t) => t.isFinal);
    items.push({
      id: `${mission.id}:done`,
      text: `Mission completed: ${mission.name}`,
      detail: ending && texts(ending.text),
    });
  }
  return items;
}

const ORIGIN: Record<number, string> = {
  1: "a spacer, raised on ships and stations",
  2: "a colonist, orphaned by the raid on Mindoir",
  3: "an orphan raised on the streets of Earth",
};
const NOTORIETY: Record<number, string> = {
  1: "the sole survivor of Akuze",
  2: "a war hero since the Skyllian Blitz",
  3: "known as ruthless since Torfan",
};

function shepardItem({ game, isFemale, origin, notoriety }: MassEffectSave): ProgressItem {
  const past = [ORIGIN[origin], NOTORIETY[notoriety]].filter(Boolean).join(", ");
  return {
    id: `me${game}:shepard`,
    text: `The hero is Commander Shepard, a ${isFemale ? "woman" : "man"}${past ? `: ${past}` : ""}`,
  };
}

/** Counters of the Paragon and Renegade points. */
const MORALITY: Record<GameNumber, { paragon: number; renegade: number }> = {
  1: { paragon: 47, renegade: 46 },
  2: { paragon: 2, renegade: 3 },
  3: { paragon: 10159, renegade: 10160 },
};
/** Too few points say nothing yet. */
const MIN_MORALITY_POINTS = 40;
/** Share of the points from which Shepard clearly leans one way. */
const CLEAR_LEANING = 0.65;

function moralityItem({ game, plot }: MassEffectSave): ProgressItem[] {
  const paragon = plot.ints.get(MORALITY[game].paragon) ?? 0;
  const renegade = plot.ints.get(MORALITY[game].renegade) ?? 0;
  const total = paragon + renegade;
  if (total < MIN_MORALITY_POINTS) return [];
  const share = paragon / total;
  const [kind, text] =
    share >= CLEAR_LEANING
      ? ["paragon", "mostly Paragon (patient, merciful, conciliatory)"]
      : share <= 1 - CLEAR_LEANING
        ? ["renegade", "mostly Renegade (blunt, ruthless, results first)"]
        : ["mixed", "torn between Paragon and Renegade"];
  return [{ id: `me${game}:morality:${kind}`, text: `Shepard's conduct so far: ${text}` }];
}

/** Everything a save has recorded of its game. */
export function progressItems(save: MassEffectSave, data: GameData): ProgressItem[] {
  return [
    { id: `me${save.game}:start`, text: `The game ${GAME_TITLE[save.game]} begins` },
    shepardItem(save),
    ...missions(save, data).flatMap((mission) => missionItems(mission, data.texts)),
    ...storyEvents(save).map(({ id, text }) => ({ id: `me${save.game}:${id}`, text })),
    ...moralityItem(save),
  ];
}
