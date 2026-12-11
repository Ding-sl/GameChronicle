/**
 * A game's quests, as its packages define them (`BioQuestMap`): the journal of a save only
 * holds their numbers. See docs/mass-effect.md.
 */
import { Cursor } from "./cursor";

/** A stage of a quest: the title and the text the journal shows for it. */
export interface QuestGoal {
  name: number;
  text: number;
  /** Story flag set once the goal is reached; -1 when a condition decides instead. */
  flag: number;
}

export interface QuestTask {
  isFinal: boolean;
  name: number;
  text: number;
}

export interface QuestDefinition {
  /** A mission, as opposed to an assignment. */
  isMission: boolean;
  goals: QuestGoal[];
  tasks: QuestTask[];
}

/** Texts are numbers in the talk tables. */
export function readQuestMap(bytes: Uint8Array): Map<number, QuestDefinition> {
  const c = new Cursor(bytes);
  const readGoal = (): QuestGoal => {
    c.i32(); // version
    const name = c.i32();
    const text = c.i32();
    c.i32(); // condition
    return { name, text, flag: c.i32() };
  };
  const readTask = (): QuestTask => {
    c.i32(); // version
    const isFinal = c.i32() !== 0;
    const name = c.i32();
    const text = c.i32();
    c.skipList(() => c.skip(4)); // items
    c.skip(8); // planet
    const waypoint = c.i32();
    if (waypoint > 0) c.skip(waypoint);
    return { isFinal, name, text };
  };
  const quests = new Map<number, QuestDefinition>();
  for (let left = c.count(); left > 0; left--) {
    const id = c.i32();
    c.i32(); // version
    const isMission = c.i32() !== 0;
    const goals = c.list(readGoal);
    const tasks = c.list(readTask);
    c.skipList(() => c.skip(6 * 4)); // items
    quests.set(id, { isMission, goals, tasks });
  }
  return quests;
}
