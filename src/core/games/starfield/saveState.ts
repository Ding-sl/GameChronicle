/**
 * What a save tells: the lines said, the quests and their journal, the places visited, the
 * skills and the game's counters. Layouts in docs/starfield.md#saves.
 */
import { formOfRefId, keyOf } from "../bethesda/forms";
import {
  ACTOR_TYPE,
  changeForms,
  Cursor,
  LINE_TYPE,
  LOCATION_TYPE,
  QUEST_TYPE,
  readBody,
  readStatistics,
  type ChangeForm,
  type SaveBody,
} from "./saveFile";

/** A form as `plugin|object id`, the plugin in lower case; null for one created during play. */
export type Form = string | null;

/** What was read of a save, kept in the app's data. */
export interface PartlyRead {
  /** Records left out because their layout is not understood; absent when there is none. */
  notUnderstood?: number;
}

/** What the dialogue of a save needs, read from every save of a playthrough. */
export interface SaidLines extends PartlyRead {
  location: string;
  /** Object ids of the lines said, by plugin. */
  said: Record<string, number[]>;
  /** Place of each quest among those the player met, in the order they came. */
  questRanks: Record<string, number>;
}

export interface QuestState {
  form: string;
  isEnabled: boolean;
  isCompleted: boolean;
  rank?: number;
  /** Stages done, in the save's order. */
  stages: number[];
  objectives: [index: number, state: number][];
  /** What the quest's roles stand for: the role's id, its form, and the base of that form. */
  aliases: [id: number, form: Form, base: Form][];
}

/** What the progress and the quest panel need, read from the last save of each session. */
export interface JournalState extends PartlyRead {
  quests: QuestState[];
  /** Places the player set foot in, by the game hour of the first visit. */
  places: [form: string, hour: number][];
  /** Everything of the player's own record that may be a skill, a trait or a background. */
  playerForms: string[];
  statistics: Record<string, number>;
}

const formKey = (body: SaveBody, refId: number): Form => {
  const form = formOfRefId(refId, body);
  return form && keyOf(form);
};

const SAID = 0x40000000;
const QUEST_RANK = 0x01000000;

export async function readSaidLines(file: Uint8Array): Promise<SaidLines> {
  const body = await readBody(file);
  const said: Record<string, number[]> = {};
  const questRanks: Record<string, number> = {};
  let notUnderstood = 0;
  for (const change of changeForms(body, new Set([LINE_TYPE, QUEST_TYPE]))) {
    if (change.type === QUEST_TYPE) {
      // It only orders the conversations: a record not understood is no reason to lose them.
      try {
        const quest = questRank(body, change);
        if (quest) questRanks[quest.form] = quest.rank;
      } catch {
        notUnderstood++;
      }
      continue;
    }
    if ((change.changeFlags & SAID) === 0) continue;
    const line = formOfRefId(change.refId, body);
    if (line) (said[line.plugin.toLowerCase()] ??= []).push(line.objectId);
  }
  return { location: body.header.location, said, questRanks, ...(notUnderstood > 0 && { notUnderstood }) };
}

function questRank(body: SaveBody, change: ChangeForm): { form: string; rank: number } | null {
  if ((change.changeFlags & QUEST_RANK) === 0) return null;
  const quest = parseQuest(body, change);
  return quest?.rank === undefined ? null : { form: quest.form, rank: quest.rank };
}

const PLAYER = "starfield.esm|14";

export async function readJournalState(file: Uint8Array): Promise<JournalState> {
  const body = await readBody(file);
  const quests: QuestState[] = [];
  const places: [string, number][] = [];
  let playerForms: string[] = [];
  let notUnderstood = 0;
  for (const change of changeForms(body, new Set([ACTOR_TYPE, QUEST_TYPE, LOCATION_TYPE]))) {
    if (change.type === QUEST_TYPE) {
      const quest = parseQuest(body, change);
      // Without an objective, it is one of the game's own mechanisms, never in the journal.
      if (quest?.objectives.some(([, state]) => state !== OBJECTIVE_UNSEEN)) quests.push(quest);
    } else if (change.type === LOCATION_TYPE) {
      const form = formKey(body, change.refId);
      try {
        const hour = firstVisitHour(change);
        if (form && hour !== null) places.push([form, hour]);
      } catch {
        notUnderstood++;
      }
    } else if (formKey(body, change.refId) === PLAYER) {
      playerForms = [...new Set(change.refs.flatMap((ref) => formKey(body, ref) ?? []))];
    }
  }
  return { quests, places, playerForms, statistics: readStatistics(body), ...(notUnderstood > 0 && { notUnderstood }) };
}

const QUEST_BASE = 0x1;
const QUEST_FLAGS = 0x2;
const QUEST_NUMBER = 0x4;
const QUEST_STAGES = 0x80000000;
const QUEST_OBJECTIVES = 0x20000000;
const QUEST_ALIASES = 0x10000000;
const QUEST_INSTANCES = 0x08000000;
const QUEST_BYTE = 0x04000000;
const QUEST_TIMES = 0x02000000;
const ENABLED = 0x1;
const COMPLETED = 0x2;
const OBJECTIVE_UNSEEN = 0;
/** Kind of value of the event that started a quest that is a number, not a form. */
const NUMBER_VALUE = 3;
/** References of a role filled with something made for the quest, its own included. */
const CREATED_ROLE_REFS = 5;

/** Null for a quest made during play; an error when the record does not end where it should. */
function parseQuest(body: SaveBody, { refId, changeFlags, refs, data }: ChangeForm): QuestState | null {
  const form = formKey(body, refId);
  if (!form) return null;
  const has = (flag: number) => (changeFlags & flag) !== 0;
  const c = new Cursor(data, 0);
  // The first reference is the quest itself.
  let nextRef = 1;
  const ref = () => formKey(body, refs[nextRef++] ?? 0);
  // A record without its flags does not say that the quest was stopped.
  const quest: QuestState = { form, isEnabled: true, isCompleted: false, stages: [], objectives: [], aliases: [] };

  if (has(QUEST_BASE)) c.at += 6;
  if (has(QUEST_FLAGS)) {
    const flags = c.u32();
    quest.isEnabled = (flags & ENABLED) !== 0;
    quest.isCompleted = (flags & COMPLETED) !== 0;
  }
  if (has(QUEST_NUMBER)) c.u32();
  if (has(QUEST_STAGES)) {
    for (let n = c.vsval(); n > 0; n--) {
      const stage = c.u16();
      if (c.u8() !== 0) quest.stages.push(stage);
    }
  }
  if (has(QUEST_OBJECTIVES)) {
    for (let n = c.vsval(); n > 0; n--) {
      quest.objectives.push([c.u32(), c.u32()]);
      c.u32();
    }
  }
  if (has(QUEST_ALIASES)) {
    c.u8();
    nextRef += c.u16();
    for (let n = c.u32(); n > 0; n--) {
      c.u32();
      nextRef += c.u8() !== 0 ? CREATED_ROLE_REFS : 1;
    }
    for (let n = c.u32(); n > 0; n--) {
      c.u32();
      nextRef++;
    }
    if (c.u8() !== 0) {
      c.at += 8;
      for (let n = c.u32(); n > 0; n--) {
        if (c.u32() === NUMBER_VALUE) c.u32();
        else nextRef++;
      }
    }
  }
  if (has(QUEST_INSTANCES)) {
    c.u32();
    for (let n = c.vsval(); n > 0; n--) {
      c.u32();
      // Each run of a repeatable quest fills its roles again: the last one counts.
      quest.aliases = [];
      for (let k = c.vsval(); k > 0; k--) {
        quest.aliases.push([c.u32(), ref(), ref()]);
        c.u32();
      }
      for (let k = c.vsval(); k > 0; k--) {
        nextRef++;
        c.u32();
      }
      c.at += 3;
    }
  }
  if (has(QUEST_BYTE)) c.u8();
  if (has(QUEST_TIMES)) c.at += 9;
  if (has(QUEST_RANK)) quest.rank = c.vsval();
  if (c.at !== data.length || nextRef !== Math.max(refs.length, 1)) throw new Error("Quest record not understood");
  return quest;
}

const LOCATION_BASE = 0x1;
const LOCATION_DISCOVERED = 0x08000000;
const LOCATION_COUNTS = [0x01000000, 0x10000000];
const LOCATION_VISITS = 0x04000000;
const LOCATION_VALUES = 0x02000000;

/**
 * Game hour the player first set foot in a place; null for one never entered or seen from
 * orbit; an error when the record does not end where it should.
 */
function firstVisitHour({ changeFlags, data }: ChangeForm): number | null {
  const has = (flag: number) => (changeFlags & flag) !== 0;
  if (!has(LOCATION_VISITS)) return null;
  const c = new Cursor(data, 0);
  if (has(LOCATION_BASE)) c.at += 6;
  if (has(LOCATION_DISCOVERED)) c.at += 2;
  for (const count of LOCATION_COUNTS) if (has(count)) c.vsval();
  c.at += 8; // hour of the last visit, and one more
  const hour = c.u32();
  // Orbits, systems and the game's own cells have no level.
  const level = c.u32();
  if (has(LOCATION_VALUES)) {
    const present = Array.from({ length: Math.ceil(c.vsval() / 8) }, c.u8);
    for (const bits of present) for (let b = bits; b > 0; b >>= 1) if (b & 1) c.u32();
    c.vsval();
  }
  if (c.at !== data.length) throw new Error("Place record not understood");
  return level > 0 ? hour : null;
}
