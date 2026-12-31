/**
 * Quest journal of a save, read from its change forms.
 *
 * Quest data (type 8), in order, each part present when its change flag is set:
 * u16 runtime flags (0x2); stages (0x80000000): vsval count, then u16 index + u8 flags;
 * objectives (0x20000000): vsval count, then u32 index + u32 state. The rest (run data,
 * aliases…) is not needed.
 */
import type { Io } from "../../io";
import type { Quest, QuestStatus } from "../../types";
import { formOfRefId, readVsval } from "../bethesda/forms";
import { readCachedSaves } from "../bethesda/saveCache";
import { changeForms } from "./changeForms";
import type { GameNames } from "./names";
import { parseSaveTables } from "./saveFile";

const CHANGE_FORM_QUEST = 8;
const CHANGE_FLAGS = 0x2;
const CHANGE_STAGES = 0x80000000;
const CHANGE_OBJECTIVES = 0x20000000;
const QUEST_ENABLED = 0x1;
const QUEST_COMPLETED = 0x2;
const QUEST_FAILED = 0x40;
/** Objective states: 1 shown and in progress, 3 completed (2 is seen on stopped quests). */
const OBJECTIVE_SHOWN = 1;

/** One quest as the save records it, before any name is looked up. */
export interface RawQuest {
  plugin: string;
  objectId: number;
  flags: number;
  /** [objective index, state] */
  objectives: [number, number][];
}

/** Quests of a save that have objectives (journal quests, not technical ones). */
export async function readQuestStates(bytes: Uint8Array): Promise<RawQuest[]> {
  const save = parseSaveTables(bytes);
  const quests: RawQuest[] = [];
  for (const { type, changeFlags, refId, readData } of changeForms(save)) {
    if (type !== CHANGE_FORM_QUEST || !(changeFlags & CHANGE_OBJECTIVES)) continue;
    const form = formOfRefId(refId, save);
    if (form) quests.push({ ...form, ...parseQuestData(await readData(), changeFlags) });
  }
  return quests;
}

function parseQuestData(data: Uint8Array, changeFlags: number): Pick<RawQuest, "flags" | "objectives"> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let p = 0;
  let flags = 0;
  if (changeFlags & CHANGE_FLAGS) {
    flags = view.getUint16(0, true);
    p = 2;
  }
  if (changeFlags & CHANGE_STAGES) {
    const [count, next] = readVsval(view, p);
    p = next + count * 3;
  }
  const [count, next] = readVsval(view, p);
  const objectives: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    objectives.push([view.getUint32(next + i * 8, true), view.getUint32(next + 4 + i * 8, true)]);
  }
  return { flags, objectives };
}

function statusOf(quest: RawQuest): QuestStatus {
  if (quest.flags & QUEST_COMPLETED) return "completed";
  if (quest.flags & QUEST_FAILED || !(quest.flags & QUEST_ENABLED)) return "ended";
  return "active";
}

/** Game text markers filled in at play time ("<Alias=RiverwoodFriend>"). */
const PLACEHOLDER = /<(?:Alias|Global|BaseName)[^>]*>/gi;

/** Names a save's raw quests; quests without a name are left out. */
export async function nameQuests(raw: RawQuest[], names: GameNames): Promise<Quest[]> {
  const quests: Quest[] = [];
  for (const q of raw) {
    const form = { plugin: q.plugin, objectId: q.objectId };
    const name = await names.name(form);
    if (!name) continue;
    const status = statusOf(q);
    const objectives: string[] = [];
    if (status === "active") {
      for (const [index, state] of q.objectives) {
        if (state !== OBJECTIVE_SHOWN) continue;
        const text = await names.objective(form, index);
        if (text) objectives.push(text.replace(PLACEHOLDER, "…").trim());
      }
    }
    quests.push({ id: `${q.plugin.toLowerCase()}|${q.objectId.toString(16)}`, name, status, objectives });
  }
  return quests;
}

/** Raw quests of each save (`saveFile` -> .ess path), cached (see saveCache.ts). */
export const readRawJournals = (io: Io, cacheName: string, essPaths: Map<string, string>) =>
  readCachedSaves(io, cacheName, essPaths, readQuestStates, { area: "quests", message: "Quest journal unreadable" });
