/**
 * Quest journal of a save, read from its change forms.
 *
 * Change form: RefID (3 bytes, big-endian), u32 change flags, u8 type (low 6 bits; the
 * top 2 give the width of the two lengths: u8, u16 or u32), u8 version, length of the
 * data, uncompressed length (0 when the data is not zlib-compressed), data.
 *
 * Quest data (type 8), in order, each part present when its change flag is set:
 * u16 runtime flags (0x2); stages (0x80000000): vsval count, then u16 index + u8 flags;
 * objectives (0x20000000): vsval count, then u32 index + u32 state. The rest (run data,
 * aliases…) is not needed.
 */
import type { Io } from "../../io";
import { joinPath } from "../../io";
import type { Quest, QuestStatus } from "../../types";
import { inflate } from "../zlib";
import { formOfRefId, type GameNames } from "./names";
import { parseSaveTables } from "./saveFile";
import { warn } from "../../warnings";

const CHANGE_FORM_QUEST = 8;
const CHANGE_FLAGS = 0x2;
const CHANGE_STAGES = 0x80000000;
const CHANGE_OBJECTIVES = 0x20000000;
const QUEST_ENABLED = 0x1;
const QUEST_COMPLETED = 0x2;
const QUEST_FAILED = 0x40;
/** Objective states: 1 shown and in progress, 3 completed (2 is seen on stopped quests). */
const OBJECTIVE_SHOWN = 1;
const CACHE_VERSION = 1;

/** One quest as the save records it, before any name is looked up. */
export interface RawQuest {
  plugin: string;
  objectId: number;
  flags: number;
  /** [objective index, state] */
  objectives: [number, number][];
}

/** Variable-size integer: the low 2 bits give the width (1, 2 or 4 bytes). */
function readVsval(view: DataView, at: number): [value: number, next: number] {
  const width = view.getUint8(at) & 3;
  if (width === 0) return [view.getUint8(at) >> 2, at + 1];
  if (width === 1) return [view.getUint16(at, true) >> 2, at + 2];
  return [view.getUint32(at, true) >>> 2, at + 4];
}

/** Quests of a save that have objectives (journal quests, not technical ones). */
export async function readQuestStates(bytes: Uint8Array): Promise<RawQuest[]> {
  const save = parseSaveTables(bytes);
  const { body } = save;
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const quests: RawQuest[] = [];
  let p = save.changeFormsAt;
  for (let i = 0; i < save.changeFormCount; i++) {
    const refId = (body[p] << 16) | (body[p + 1] << 8) | body[p + 2];
    const changeFlags = view.getUint32(p + 3, true);
    const type = body[p + 7] & 0x3f;
    const width = [1, 2, 4][body[p + 7] >> 6];
    p += 9;
    const readLength = () => {
      const value = width === 1 ? body[p] : width === 2 ? view.getUint16(p, true) : view.getUint32(p, true);
      p += width;
      return value;
    };
    const length = readLength();
    const uncompressed = readLength();
    const start = p;
    p += length;
    if (type !== CHANGE_FORM_QUEST || !(changeFlags & CHANGE_OBJECTIVES)) continue;
    const form = formOfRefId(refId, save);
    if (!form) continue;
    let data = body.subarray(start, start + length);
    if (uncompressed > 0) data = await inflate(data);
    quests.push({ ...form, ...parseQuestData(data, changeFlags) });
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

interface JournalCache {
  version: number;
  /** Save file -> its raw quests; a save never changes once written. */
  saves: Record<string, RawQuest[]>;
}

/**
 * Raw quests of each save (`saveFile` -> .ess path), cached per character in the app data
 * since reading a save means decompressing about 10 MB.
 */
export async function readRawJournals(
  io: Io,
  cacheName: string,
  essPaths: Map<string, string>,
): Promise<Map<string, RawQuest[]>> {
  const cachePath = joinPath(io.dataDir, "cache", cacheName);
  let cache: JournalCache = { version: CACHE_VERSION, saves: {} };
  try {
    const stored = JSON.parse((await io.readText(cachePath)) ?? "null") as JournalCache | null;
    if (stored?.version === CACHE_VERSION) cache = stored;
  } catch (error) {
    warn("cache", "Unreadable journal cache; it will be rebuilt", error);
  }
  const out = new Map<string, RawQuest[]>();
  let isChanged = false;
  for (const [file, path] of essPaths) {
    if (!(file in cache.saves)) {
      try {
        cache.saves[file] = await readQuestStates(await io.readBytes(path));
        isChanged = true;
      } catch (error) {
        warn("quests", "Quest journal unreadable", error, file);
        continue;
      }
    }
    out.set(file, cache.saves[file]);
  }
  if (isChanged) await io.writeText(cachePath, JSON.stringify(cache));
  return out;
}
