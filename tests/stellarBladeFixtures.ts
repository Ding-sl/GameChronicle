/** Fictional Stellar Blade files, written in the game's formats (see docs/stellar-blade.md). */
import type { RunState, SavedQuest } from "../src/core/games/stellarblade/saveFile";
import { ioStore, locresFile, pakFile, props, shortGvasFile, shortInt, shortStruct, shortStructs, shortTag, Writer } from "./unrealFixtures";

const UNIX_EPOCH_MS = 62_135_596_800_000n;
const TICKS_PER_MS = 10_000n;
const ACTIVE = "Progress";

// --- Save

export interface SaveFixture {
  savedAtMs: number;
  startedAtMs: number;
  playtimeSec: number;
  cycle?: number;
  /** As the save lists it, with what a New Game+ kept. */
  state: RunState;
  before?: RunState;
}

export const quest = (id: string, updatedAtMs: number, objectives?: string[]): SavedQuest => ({
  id,
  state: objectives ? "active" : "completed",
  updatedAtMs,
  objectives: objectives ?? [],
});
export const runState = (state: Partial<RunState>): RunState => ({ quests: [], scenes: [], milestones: [], camps: [], ...state });

/** The same date and time in local time, written as if it were UTC. */
const localMs = (ms: number) => ms - new Date(ms).getTimezoneOffset() * 60_000;
const ticks = (ms: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, (BigInt(ms) + UNIX_EPOCH_MS) * TICKS_PER_MS, true);
  return b;
};
const string = (text: string) => new Writer().fstring(text).done();
const name = (key: string, value: string) => shortTag(key, "NameProperty", [], string(value));
const enumOf = (key: string, type: string, value: string) => shortTag(key, "EnumProperty", [type], string(`${type}::${value}`));
const bool = (key: string, value: boolean) => shortTag(key, "BoolProperty", [], Uint8Array.of(value ? 1 : 0));
const map = (key: string, keyType: string, valueType: string, entries: [string, Uint8Array][]) => {
  const w = new Writer().i32(0).i32(entries.length);
  for (const [k, v] of entries) w.fstring(k).bytes(v);
  return shortTag(key, "MapProperty", [keyType, valueType], w.done());
};

function questData({ quests }: RunState): Uint8Array {
  const items = (state: SavedQuest["state"]) =>
    quests
      .filter((q) => q.state === state)
      .map((q) =>
        props(
          name("QuestAlias", q.id),
          shortStruct("LastUpdateTimestamp", "DateTime", ticks(q.updatedAtMs)),
          shortStructs("QuestTaskGroupList", "TaskGroup", [
            props(name("TaskGroupAlias", `${q.id}_M00`), enumOf("TaskGroupState", "EState", "Complete")),
            ...(q.state === "active"
              ? [
                  props(
                    name("TaskGroupAlias", `${q.id}_M01`),
                    enumOf("TaskGroupState", "EState", "Group_Progress"),
                    shortStructs(
                      "TaskInfoList",
                      "TaskInfo",
                      q.objectives.map((o) =>
                        props(shortStructs("TaskList", "Task", [props(name("TaskAlias", o), enumOf("TaskState", "ETaskState", `Task_${ACTIVE}`))])),
                      ),
                    ),
                  ),
                ]
              : []),
          ]),
        ),
      );
  return props(
    shortStructs("CompleteQuestList", "Quest", items("completed")),
    shortStructs("FailedQuestList", "Quest", items("ended")),
    shortStructs("ProgressQuestList", "Quest", items("active")),
  );
}

const theater = ({ scenes }: RunState) => {
  const w = new Writer().i32(0).i32(scenes.length);
  for (const scene of scenes) w.fstring(scene);
  return props(shortTag("LevelSeqPlayingSet", "SetProperty", ["NameProperty"], w.done()));
};
const achievements = ({ milestones }: RunState) =>
  props(
    shortStructs("AchievementList", "Achievement", [
      props(name("AchievementAlias", "Kill_Character_DED_M_Unfinished"), bool("bCompleted", false)),
      ...milestones.map((m) => props(name("AchievementAlias", m), bool("bCompleted", true))),
    ]),
  );
const dots = ({ camps }: RunState) =>
  props(shortStructs("RedDotArray", "RedDot", ["Menu_Map", ...camps].map((dot) => props(name("DotAlias", dot)))));
const actor = ({ lastCamp }: RunState) => props(name("SoundEventAlias", lastCamp ?? "None"));

/** A `StellarBladeSave00.sav`. */
export function saveFile({ savedAtMs, startedAtMs, playtimeSec, cycle = 0, state, before }: SaveFixture): Uint8Array {
  const count = (n: number) => new Writer().i32(n).done();
  const endings = (run: RunState) => (run.ending ? [run.ending] : []).map(({ id, atMs }): [string, Uint8Array] => [`EndingTimeStamp_${id}`, ticks(localMs(atMs))]);
  const body = props(
    map("DataMap_int32", "StrProperty", "IntProperty", [
      ["PlayTime", count(playtimeSec)],
      ["NewGamePlusPlayCount", count(cycle)],
    ]),
    map("DataMap_int64", "StrProperty", "Int64Property", [["DateTime", ticks(savedAtMs)], ["EndingTimeStamp_Unreached", new Uint8Array(8)], ...endings(state)]),
    shortStruct("NewGameCreateTime", "DateTime", ticks(localMs(startedAtMs))),
    map("DataMap_SBQuest", "StrProperty", "StructProperty", [["Player", questData(state)]]),
    shortStruct("TheaterStorage", "Theater", theater(state)),
    shortStruct("SBAchievement", "Achievements", achievements(state)),
    shortStruct("UIStorage", "UI", dots(state)),
    map("DataMap_SBActor", "StrProperty", "StructProperty", [["Player", actor(state)]]),
    ...(before
      ? [
          shortStruct(
            "NewGamePlusBaseData",
            "BaseData",
            props(
              shortStruct("QuestData", "Quests", questData(before)),
              shortStruct("TheaterData", "Theater", theater(before)),
              shortStruct("AchievementSaveData", "Achievements", achievements(before)),
              shortStruct("UISaveData", "UI", dots(before)),
              shortStruct("ActorSaveData", "Actor", actor(before)),
              ...endings(before).map(([key, at]) => shortTag(key, "Int64Property", [], at)),
            ),
          ),
        ]
      : []),
    shortInt("Unused", 1),
  );
  return new Writer().bytes(new TextEncoder().encode("EVAS")).i32(1).bytes(shortGvasFile("/Script/SB.SBSaveGame", body)).done();
}

// --- Game archives

export interface LineFixture {
  key: string;
  speaker?: string;
  /** In seconds; without it, the line has no timing. */
  at?: number;
}
const TICKS_PER_SEC = 24_000;

/** A scene's asset: its lines in this order, then the scenes it refers to (paths under `/Game/`). */
export function sceneAsset(lines: LineFixture[], scenes: string[] = []): Uint8Array {
  const w = new Writer().zeros(40);
  for (const { key, speaker, at } of lines) {
    if (speaker) w.fstring(speaker).zeros(8);
    w.fstring(key).zeros(12);
    if (at !== undefined) w.u8(1).i32(at * TICKS_PER_SEC).u8(1).i32((at + 2) * TICKS_PER_SEC);
    w.zeros(48);
  }
  for (const scene of scenes) w.fstring(`/Game/${scene}`);
  return w.zeros(16).done();
}

/** The game's archives: scenes by their path under `SB/Content/`, and the texts. */
export function gameFiles(paks: string, scenes: Record<string, Uint8Array>, texts: Record<string, Record<string, string>>): Record<string, Uint8Array> {
  const { utoc, ucas } = ioStore(Object.fromEntries(Object.entries(scenes).map(([path, data]) => [`SB/Content/${path}.uasset`, data])));
  return {
    [`${paks}\\pakchunk0-WindowsNoEditor.utoc`]: utoc,
    [`${paks}\\pakchunk0-WindowsNoEditor.ucas`]: ucas,
    [`${paks}\\pakchunk0-WindowsNoEditor.pak`]: pakFile([
      { path: "SB/Content/Localization/Game/en/Game.locres", data: locresFile(texts, 4), oodleBlockSize: 4096 },
    ]),
  };
}
