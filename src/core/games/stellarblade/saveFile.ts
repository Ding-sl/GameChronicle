/**
 * Stellar Blade's save (`StellarBladeSave00.sav`): quests with their dates, scenes played,
 * achievements, camps, playtime, and the end of the run before a New Game+. See
 * docs/stellar-blade.md.
 */
import { readGvas, type GvasProps, type GvasValue } from "../unreal/gvas";
import { entryOf, isProps, listOf, optional, stringsOf, ticksToMs } from "../unreal/values";

export const SAVE_CLASS = "/Script/SB.SBSaveGame";
/** `EVAS` and a number, before the engine's own save. */
const HEADER_SIZE = 8;
const HEADER_MAGIC = "EVAS";
const NO_NAME = "None";
const IN_PROGRESS = /_Progress$/;
/** Dates of the endings, one property for each; 0 for one that was not reached. */
const ENDING = /^EndingTimeStamp_(.+)$/;
const DOCUMENT = /^Ach_Album_Unlock_Item_/;
const MAIN_QUEST = /^Quest_Epic_/;
const HOUR_MS = 60 * 60 * 1000;
/** The time zones go from UTC-12 to UTC+14. */
const MAX_BEHIND_UTC_MS = 12 * HOUR_MS;
const MAX_AHEAD_OF_UTC_MS = 14 * HOUR_MS;

export type QuestState = "active" | "completed" | "ended";

export interface SavedQuest {
  /** Internal name (`Quest_Sub_018`). */
  id: string;
  state: QuestState;
  updatedAtMs: number;
  /** Text keys of what is under way, for an active quest: its tasks, or the stage without them. */
  objectives: string[];
}

/** What a run holds at one moment. */
export interface RunState {
  quests: SavedQuest[];
  /** Scenes played for the first time in this run, in order. */
  scenes: string[];
  /** Achievements of the game's own workings (area entered, boss killed, document found), in order. */
  milestones: string[];
  /** Internal names of the camps found (`DED10_Camp_01`); when is not known. */
  camps: string[];
  /** Camp of the last rest. */
  lastCamp?: string;
  /** `localMs`: the local time the save gives, read as if it were UTC. See `endedAtMs`. */
  ending?: { id: string; localMs: number };
}

export interface StellarBladeSave {
  savedAtMs: number;
  /** Time played, New Game+ after New Game+. */
  playtimeSec: number;
  /** 0 for the first run, then the number of the New Game+. */
  cycle: number;
  /** When this run began: in seconds by the clock of the PC, whatever its time zone. */
  run: number;
  state: RunState;
  /** The run before, as it ended; only in a New Game+. */
  before?: RunState;
}

/**
 * When a run reached its ending. The save gives the local time without its time zone, and the PC may
 * have changed zone since: an episode would change with it. So it is worked out from the save alone,
 * as the earliest time it may be: after the last main quest before it, dated in UTC, and no further
 * from the local time than a time zone goes, at the same minute, since most of them differ by whole
 * hours. That is the right time when the ending comes less than an hour after the quest.
 */
export function endedAtMs({ ending, quests }: RunState): number | undefined {
  if (!ending) return undefined;
  const { localMs } = ending;
  const before = quests.filter((q) => MAIN_QUEST.test(q.id) && q.state !== "active" && q.updatedAtMs <= localMs + MAX_BEHIND_UTC_MS);
  const earliest = Math.max(localMs - MAX_AHEAD_OF_UTC_MS, ...before.map((q) => q.updatedAtMs));
  return earliest + ((localMs - earliest + MAX_AHEAD_OF_UTC_MS) % HOUR_MS);
}

/** The structures of a list; one that is something else is an error, not one less. */
function structsOf(props: GvasProps, name: string): GvasProps[] {
  return listOf(props, name).map((item) => {
    if (!isProps(item)) throw new Error(`Stellar Blade save: ${name} not read`);
    return item;
  });
}

function nameOf(props: GvasProps, name: string): string {
  const value = optional(props, name);
  if (typeof value !== "string") throw new Error(`Stellar Blade save: ${name} is not a name`);
  return value;
}

/** A name the game may leave out; "" then. */
const optionalName = (props: GvasProps, name: string) => (optional(props, name) === undefined ? "" : nameOf(props, name));

/** A date of the engine; of another type, an error: it would count as no date. */
function ticksOf(value: GvasValue, name: string): bigint {
  if (typeof value !== "bigint") throw new Error(`Stellar Blade save: ${name} is not a date`);
  return value;
}

function isSet(props: GvasProps, name: string): boolean {
  const value = optional(props, name) ?? false;
  if (typeof value !== "boolean") throw new Error(`Stellar Blade save: ${name} is neither true nor false`);
  return value;
}

function propsOf(props: GvasProps, name: string): GvasProps {
  const value = optional(props, name);
  if (!isProps(value)) throw new Error(`Stellar Blade save without ${name}`);
  return value;
}

/** What the save files under its only player, in a map with one entry. */
function ofPlayer(props: GvasProps, name: string): GvasProps {
  const [entry] = listOf(props, name);
  const value = Array.isArray(entry) ? entry[1] : undefined;
  if (!isProps(value)) throw new Error(`Stellar Blade save without ${name}`);
  return value;
}

const PLAYER_PARTS = ["DataMap_SBQuest", "DataMap_SBActor"];
const PARTS = ["TheaterStorage", "SBAchievement", "UIStorage"];
const QUEST_COMPLETED = /^Complete_Quest_/;

/** The parts of a save a run is read from. One with nothing in it yet is left out by the game. */
function partsOf(props: GvasProps): (name: string) => GvasProps {
  const absent = [...PLAYER_PARTS, ...PARTS].filter((name) => optional(props, name) === undefined);
  const part = (name: string): GvasProps => {
    if (absent.includes(name)) return {};
    return PLAYER_PARTS.includes(name) ? ofPlayer(props, name) : propsOf(props, name);
  };
  // Once a quest is completed they all hold something: the save is not of the known form.
  const isUnderWay = listOf(part("DataMap_SBQuest"), "CompleteQuestList").length > 0 || milestonesOf(part("SBAchievement")).some((m) => QUEST_COMPLETED.test(m));
  if (absent.length > 0 && isUnderWay) throw new Error(`Stellar Blade save without ${absent.join(", ")}`);
  return part;
}

/** Tasks under way of a stage under way; the stage itself when it lists none. */
function objectivesOf(quest: GvasProps): string[] {
  return structsOf(quest, "QuestTaskGroupList")
    .filter((stage) => IN_PROGRESS.test(optionalName(stage, "TaskGroupState")))
    .flatMap((stage) => {
      const tasks = structsOf(stage, "TaskInfoList")
        .flatMap((info) => structsOf(info, "TaskList"))
        .filter((task) => IN_PROGRESS.test(optionalName(task, "TaskState")))
        .map((task) => nameOf(task, "TaskAlias"));
      return tasks.length > 0 ? tasks : [nameOf(stage, "TaskGroupAlias")];
    });
}

function questsOf(data: GvasProps): SavedQuest[] {
  const read = (list: string, state: QuestState) =>
    structsOf(data, list)
      .map((quest): SavedQuest => {
        const updatedAt = optional(quest, "LastUpdateTimestamp") ?? 0n;
        return {
          id: nameOf(quest, "QuestAlias"),
          state,
          updatedAtMs: updatedAt === 0n ? 0 : ticksToMs(ticksOf(updatedAt, "LastUpdateTimestamp")),
          objectives: state === "active" ? objectivesOf(quest) : [],
        };
      });
  return [...read("CompleteQuestList", "completed"), ...read("FailedQuestList", "ended"), ...read("ProgressQuestList", "active")];
}

function milestonesOf(data: GvasProps): string[] {
  const done = structsOf(data, "AchievementList")
    .filter((a) => isSet(a, "bCompleted"))
    .map((a) => nameOf(a, "AchievementAlias"));
  return [...new Set(done)];
}

const CAMP = /^[A-Za-z]+\d+_Camp_/;
const campsOf = (data: GvasProps) => [
  ...new Set(
    structsOf(data, "RedDotArray")
      .map((dot) => optionalName(dot, "DotAlias"))
      .filter((name) => CAMP.test(name)),
  ),
];

function endingOf(dates: [string, GvasValue][]): RunState["ending"] {
  const reached = dates.flatMap(([name, at]) => {
    const id = ENDING.exec(name)?.[1];
    if (!id || ticksOf(at, name) === 0n) return [];
    return [{ id, localMs: ticksToMs(ticksOf(at, name)) }];
  });
  return reached.sort((a, b) => b.localMs - a.localMs)[0];
}

function lastCampOf(player: GvasProps): string | undefined {
  const camp = optionalName(player, "SoundEventAlias");
  return camp === NO_NAME || camp === "" ? undefined : camp;
}

/** The state of the run before, which the game keeps in a New Game+ under other names. */
function stateBefore(base: GvasProps): RunState {
  return {
    quests: questsOf(propsOf(base, "QuestData")),
    scenes: stringsOf(propsOf(base, "TheaterData"), "LevelSeqPlayingSet"),
    milestones: milestonesOf(propsOf(base, "AchievementSaveData")),
    camps: campsOf(propsOf(base, "UISaveData")),
    lastCamp: lastCampOf(propsOf(base, "ActorSaveData")),
    ending: endingOf(Object.entries(base)),
  };
}

/**
 * What a run did itself. A New Game+ keeps the scenes and the documents of the run before;
 * quests, camps, areas and bosses start over.
 */
export function withoutCarried(state: RunState, before: RunState | undefined): RunState {
  if (!before) return state;
  const scenes = new Set(before.scenes);
  const milestones = new Set(before.milestones);
  const isSameEnding = state.ending?.id === before.ending?.id && state.ending?.localMs === before.ending?.localMs;
  return {
    ...state,
    scenes: state.scenes.filter((scene) => !scenes.has(scene)),
    milestones: state.milestones.filter((m) => !DOCUMENT.test(m) || !milestones.has(m)),
    ending: isSameEnding ? undefined : state.ending,
  };
}

export function readSave(bytes: Uint8Array): StellarBladeSave {
  if (new TextDecoder("latin1").decode(bytes.subarray(0, HEADER_MAGIC.length)) !== HEADER_MAGIC) throw new Error("Not a Stellar Blade save");
  const { className, props } = readGvas(bytes.subarray(HEADER_SIZE));
  if (className !== SAVE_CLASS) throw new Error(`Not a Stellar Blade save: ${className}`);
  const numbers = optional(props, "DataMap_int32");
  const dates = listOf(props, "DataMap_int64").filter((e): e is [string, GvasValue] => Array.isArray(e) && typeof e[0] === "string");
  const savedAt = entryOf(dates, "DateTime");
  const playtimeSec = entryOf(numbers, "PlayTime");
  const startedAt = optional(props, "NewGameCreateTime");
  if (typeof savedAt !== "bigint" || typeof playtimeSec !== "number" || typeof startedAt !== "bigint") {
    throw new Error("Stellar Blade save without its dates or playtime");
  }
  const cycle = entryOf(numbers, "NewGamePlusPlayCount") ?? 0;
  if (typeof cycle !== "number") throw new Error("Stellar Blade save: NewGamePlusPlayCount is not a number");
  const before = cycle > 0 ? stateBefore(propsOf(props, "NewGamePlusBaseData")) : undefined;
  const part = partsOf(props);
  const state: RunState = {
    quests: questsOf(part("DataMap_SBQuest")),
    scenes: stringsOf(part("TheaterStorage"), "LevelSeqPlayingSet"),
    milestones: milestonesOf(part("SBAchievement")),
    camps: campsOf(part("UIStorage")),
    lastCamp: lastCampOf(part("DataMap_SBActor")),
    ending: endingOf(dates),
  };
  return {
    savedAtMs: ticksToMs(savedAt),
    playtimeSec,
    cycle,
    run: Math.floor(ticksToMs(startedAt) / 1000),
    state: withoutCarried(state, before),
    before,
  };
}
