/**
 * A save of The Long Dark: an LZF-compressed JSON whose `global` part, compressed in turn, holds
 * the state of the whole run. Only what the story is told from is kept. See
 * docs/the-long-dark.md.
 */
import {
  asObject,
  parseObject,
  readFlag,
  readNumber,
  readObjects,
  readSection,
  readText,
  readTexts,
  type JsonObject,
} from "./json";
import { lzf } from "./lzf";

/** Counters of the survival statistics told in the story, by the signed CRC-32 of the game's name for them. */
const COUNTER_KEYS = {
  WolvesKilled: 1848017429,
  BearsKilled: 961919109,
  MooseKilled: -1108758926,
  CougarsKilled: 42192725,
  StagsKilled: -1441106409,
  RabbitsKilled: -1636773241,
  RabbitsSnared: 654825670,
  PtarmigansKilled: 231408427,
  FishCaught: -591183071,
  WolfStruggles: -116809100,
  CougarStruggles: 278800671,
  BearEncountersSurvived: 951049317,
  Blizzards: -1968244903,
  ItemsCrafted: -1469932824,
  FiresStarted: -1346237497,
} as const;
export type Counter = keyof typeof COUNTER_KEYS;
export const COUNTERS = Object.keys(COUNTER_KEYS) as Counter[];

export interface Place {
  /** Text keys; the region's is empty when the game gives none. */
  key: string;
  regionKey: string;
}

/** Places of two regions may share a name. */
export const isSamePlace = (a: Place, b: Place | undefined) => a.key === b?.key && a.regionKey === b.regionKey;

/** The journal's page of one in-game day. */
export interface DayPage {
  day: number;
  /** Entered, in order. */
  places: Place[];
  /** The game's own names (`SprainedAnkle`), in order; buffs and risks included. */
  afflictions: string[];
  hoursRested: number;
  /** Percentages; a bonus may lift them above 100. */
  conditionLow: number;
  conditionHigh: number;
  /** Typed by the player. */
  note: string;
}

export interface Mission {
  id: string;
  nameKey: string;
  descriptionKey: string;
  isActive: boolean;
  isCompleted: boolean;
}

export interface Objective {
  id: string;
  missionId: string;
  descriptionKey: string;
  isCompleted: boolean;
  /** The game does not show it to the player. */
  isHidden: boolean;
}

/** What both a save and the survival record of an ended run hold. */
export interface RunState {
  /** Local time of the PC, as digits (`2026-01-31_20-15-00`): when it was saved, or when the run ended. */
  stamp: string;
  /** The game's difficulty (`Voyageur`); empty when not given. */
  mode: string;
  /** In-game hours survived. */
  hours: number;
  /** Pages of the days gone by, oldest first. */
  pages: DayPage[];
  /** The journal's general page, typed by the player. */
  generalNotes: string;
  counters: Record<Counter, number>;
}

export type RunKind = "survival" | "story";

export interface LongDarkSave extends RunState {
  kind: RunKind;
  /** Drawn at the start of a run, in all of its saves. */
  seed: number;
  /** Typed by the player, or given by the game. */
  name: string;
  savedAtMs: number;
  day: number;
  /** Page of the day under way; its rest is not recorded yet. */
  today?: DayPage;
  missions: Mission[];
  objectives: Objective[];
  /** The game's names of the objects carried (`GEAR_…`), without repetition. */
  items: string[];
  /** Text key of the place of the save, when it has one. */
  placeKey: string;
}

/** The story episodes of the WINTERMUTE program; the fifth is another program, not read. */
const STORY_EPISODES = ["", "One", "Two", "Three", "Four"];
const STORY_MODES = ["STORY", "CHECKPOINT", "AUTOSAVE"];

/** A date as the game writes it, without time zone: the PC's. */
export function readDate(text: string): { stamp: string; ms: number } {
  const parts = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)(?:\.\d+)?$/.exec(text)?.slice(1);
  if (!parts) throw new Error("The Long Dark data: unexpected date");
  const [year, month, day, hours, minutes, seconds] = parts.map(Number);
  return {
    stamp: `${parts.slice(0, 3).join("-")}_${parts.slice(3).join("-")}`,
    ms: new Date(year, month - 1, day, hours, minutes, seconds).getTime(),
  };
}

export function readPages(from: JsonObject, key: string): DayPage[] {
  return readObjects(from, key).map((page) => readPage(page, readNumber(page, "m_DayNumber")));
}

function readPage(page: JsonObject, day: number): DayPage {
  const regionKeys = readTexts(page, "m_RegionLocIDs");
  return {
    day,
    places: readTexts(page, "m_LocationLocIDs").map((key, i) => ({ key, regionKey: regionKeys[i] ?? "" })),
    afflictions: readTexts(page, "m_Afflictions"),
    hoursRested: readNumber(page, "m_HoursRested"),
    conditionLow: readNumber(page, "m_ConditionLow"),
    conditionHigh: readNumber(page, "m_ConditionHigh"),
    note: readText(page, "m_Notes").trim(),
  };
}

/** Each counter is a number written as a text; one never moved is absent. */
export function readCounters(statistics: JsonObject): Record<Counter, number> {
  const values = asObject(statistics.m_StatsDictionary, "m_StatsDictionary");
  const read = (counter: Counter): number => {
    const text = readText(values, String(COUNTER_KEYS[counter]));
    const value = Number(text);
    if (!Number.isFinite(value)) throw new Error("The Long Dark data: unexpected statistic");
    return value;
  };
  return Object.fromEntries(COUNTERS.map((counter) => [counter, read(counter)])) as Record<Counter, number>;
}

const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(lzf(bytes));

/** A part of the save, compressed: base64, or a list of bytes in older versions. */
function readPart(parts: JsonObject, key: string): JsonObject {
  const part = parts[key];
  if (typeof part !== "string" && !Array.isArray(part)) throw new Error(`The Long Dark save without ${key}`);
  const bytes = typeof part === "string" ? Uint8Array.from(atob(part), (c) => c.charCodeAt(0)) : Uint8Array.from(part as number[]);
  return parseObject(decode(bytes), key);
}

/** A whole compressed file of the game: a save, or its profile. */
export const readFileObject = (bytes: Uint8Array): JsonObject => parseObject(decode(bytes), "file");

/** Null for a save of something else than a survival or a story episode read here (a challenge). */
export function readSave(bytes: Uint8Array): LongDarkSave | null {
  const file = readFileObject(bytes);
  const mode = readText(file, "m_GameMode");
  const isStory = STORY_MODES.includes(mode) && STORY_EPISODES.includes(readText(file, "m_Episode"));
  if (mode !== "SANDBOX" && !isStory) return null;

  const run = readPart(asObject(file.m_Dict, "m_Dict"), "global");
  const manager = readSection(run, "m_GameManagerSerialized");
  // Older versions have no part of its own for it.
  const transition =
    manager.m_SceneTransitionDataSerialized === undefined ? manager : readSection(manager, "m_SceneTransitionDataSerialized");
  if (typeof transition.m_GameRandomSeed !== "number") throw new Error("The Long Dark save without its run's number");

  const time = readSection(run, "m_TimeOfDay_Serialized");
  const day = readNumber(time, "m_UniStormDayNumberProxy");
  const log = readSection(run, "m_LogSerialized");
  const pages = readPages(log, "m_LogDayInfoList");
  const todayNumber = readNumber(log, "m_DayToLogEndOfDayInfo") || day;
  const hasToday = log.m_TodayLogDayInfo != null && !pages.some((page) => page.day === todayNumber);
  const story = readSection(run, "m_StoryMissionDataSerialized");
  const items = readObjects(readSection(run, "m_Inventory_Serialized"), "m_SerializedItems");
  const { stamp, ms } = readDate(readText(file, "m_Timestamp"));
  return {
    kind: isStory ? "story" : "survival",
    seed: transition.m_GameRandomSeed,
    name: readText(file, "m_DisplayName").trim(),
    stamp,
    savedAtMs: ms,
    mode: readText(readSection(run, "m_ExperienceModeManagerSerialized"), "m_CurrentModeType"),
    hours: readNumber(time, "m_HoursPlayedNotPausedProxy"),
    day,
    pages,
    ...(hasToday ? { today: readPage(asObject(log.m_TodayLogDayInfo, "m_TodayLogDayInfo"), todayNumber) } : {}),
    generalNotes: readText(log, "m_GeneralNotes").trim(),
    counters: readCounters(readSection(run, "m_PanelStatsSerialized")),
    missions: readObjects(story, "m_MissionInfo").map((mission) => ({
      id: readText(mission, "missionID"),
      nameKey: readText(mission, "nameLocID"),
      descriptionKey: readText(mission, "descriptionLocID"),
      isActive: readFlag(mission, "isActive"),
      isCompleted: readFlag(mission, "completedSuccessfully"),
    })),
    objectives: readObjects(story, "m_ObjectiveInfo").map((objective) => ({
      id: readText(objective, "objectiveID"),
      missionId: readText(objective, "missionID"),
      descriptionKey: readText(objective, "descriptionLocID"),
      isCompleted: readFlag(objective, "completed"),
      isHidden: readFlag(objective, "invisibleInJournal"),
    })),
    items: [...new Set(items.map((item) => readText(item, "m_PrefabName")))],
    placeKey: readText(transition, "m_Location"),
  };
}
