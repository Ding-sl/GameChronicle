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
  /** Properties the game left out. */
  absent?: string[];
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
          ...(q.updatedAtMs > 0 ? [shortStruct("LastUpdateTimestamp", "DateTime", ticks(q.updatedAtMs))] : []),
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
export function saveFile({ savedAtMs, startedAtMs, playtimeSec, cycle = 0, state, before, absent = [] }: SaveFixture): Uint8Array {
  const count = (n: number) => new Writer().i32(n).done();
  const endings = (run: RunState) => (run.ending ? [run.ending] : []).map(({ id, localMs }): [string, Uint8Array] => [`EndingTimeStamp_${id}`, ticks(localMs)]);
  const body = props(
    map("DataMap_int32", "StrProperty", "IntProperty", [
      ["PlayTime", count(playtimeSec)],
      ["NewGamePlusPlayCount", count(cycle)],
    ]),
    map("DataMap_int64", "StrProperty", "Int64Property", [["DateTime", ticks(savedAtMs)], ["EndingTimeStamp_Unreached", new Uint8Array(8)], ...endings(state)]),
    shortStruct("NewGameCreateTime", "DateTime", ticks(localMs(startedAtMs))),
    ...Object.entries({
      DataMap_SBQuest: map("DataMap_SBQuest", "StrProperty", "StructProperty", [["Player", questData(state)]]),
      TheaterStorage: shortStruct("TheaterStorage", "Theater", theater(state)),
      SBAchievement: shortStruct("SBAchievement", "Achievements", achievements(state)),
      UIStorage: shortStruct("UIStorage", "UI", dots(state)),
      DataMap_SBActor: map("DataMap_SBActor", "StrProperty", "StructProperty", [["Player", actor(state)]]),
    }).flatMap(([part, bytes]) => (absent.includes(part) ? [] : [bytes])),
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

/** Makes the last property of this name one that cannot be read, of the same size. */
export function withUnread(save: Uint8Array, property: string): Uint8Array {
  const bytes = save.slice();
  const view = new DataView(bytes.buffer);
  const name = new TextDecoder("latin1").decode(string(property));
  const typeAt = new TextDecoder("latin1").decode(bytes).lastIndexOf(name) + name.length;
  const lengthAt = (at: number) => 4 + view.getInt32(at, true);
  const type = new TextDecoder().decode(bytes.subarray(typeAt + 4, typeAt + lengthAt(typeAt) - 1));
  let end = typeAt + lengthAt(typeAt);
  const size = view.getInt32(end, true);
  end += 8;
  if (type === "EnumProperty" || type === "StructProperty") end += lengthAt(end);
  if (type === "StructProperty") end += 16;
  if (type === "BoolProperty") end += 1;
  end += 1 + size;
  const asText = (length: number) => shortTag(property, "StrProperty", [], new Uint8Array(length).fill(0x7f)).subarray(name.length);
  bytes.set(asText(end - typeAt - asText(0).length), typeAt);
  return bytes;
}

// --- Game archives

export interface LineFixture {
  key: string;
  speaker?: string;
  /** In seconds; without it, the line has no timing. */
  at?: number;
}
const TICKS_PER_SEC = 24_000;

export interface SceneFixture {
  lines: LineFixture[];
  /** Assets it refers to (paths under `/Game/`), in the order it lists them. */
  parts: PartFixture[];
}
/** Alone, a path is played in the order of the list; with `at: null`, the asset is only named. */
type PartFixture = string | { path: string; /** In seconds. */ at: number | null };

export const scene = (lines: LineFixture[], parts: PartFixture[] = []): SceneFixture => ({ lines, parts });
const NO_ID = 0xffff_ffff_ffff_ffffn;
/** Any number of its own does for an asset's id. */
const idOf = (path: string) => [...path].reduce((id, c) => (id * 131n + BigInt(c.charCodeAt(0))) % (1n << 62n), 7n);
const u64 = (value: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, value, true);
  return b;
};

/** A scene's asset: a header, its imports and exports, then its lines and the assets it plays. */
export function sceneAsset({ lines, parts }: SceneFixture, path = ""): Uint8Array {
  const all = parts.map((part) => (typeof part === "string" ? { path: part, at: undefined } : part));
  const played = all.filter((part) => part.at !== null);
  const importsAt = 64;
  const exportsAt = importsAt + played.length * 8;
  const bundlesAt = exportsAt + 2 * 72;
  const w = new Writer().zeros(40).i32(importsAt).i32(exportsAt).i32(bundlesAt).i32(bundlesAt).i32(0).i32(0);
  for (const part of played) w.bytes(u64(idOf(part.path)));
  for (const id of [NO_ID, idOf(path)]) w.zeros(56).bytes(u64(id)).zeros(8);
  for (const { key, speaker, at } of lines) {
    if (speaker) w.fstring(speaker).zeros(8);
    w.fstring(key).zeros(12);
    if (at !== undefined) w.u8(1).i32(at * TICKS_PER_SEC).u8(1).i32((at + 2) * TICKS_PER_SEC);
    w.zeros(48);
  }
  played.forEach(({ at }, i) => {
    w.i32(-i - 1).zeros(12);
    if (typeof at === "number") w.u8(1).i32(at * TICKS_PER_SEC).u8(0).i32((at + 10) * TICKS_PER_SEC);
    w.zeros(24);
  });
  for (const part of all) w.fstring(`/Game/${part.path}`);
  return w.zeros(16).done();
}

/** An archive of scenes, by their path under `SB/Content/`. */
export function sceneArchive(paks: string, name: string, scenes: Record<string, SceneFixture>): Record<string, Uint8Array> {
  const { utoc, ucas } = ioStore(Object.fromEntries(Object.entries(scenes).map(([path, asset]) => [`SB/Content/${path}.uasset`, sceneAsset(asset, path)])));
  return { [`${paks}\\${name}.utoc`]: utoc, [`${paks}\\${name}.ucas`]: ucas };
}

type TextTables = Record<string, Record<string, string>>;

/** The game's archives: scenes by their path under `SB/Content/`, and the texts in English and in French. */
export function gameFiles(paks: string, scenes: Record<string, SceneFixture>, texts: TextTables, french = texts): Record<string, Uint8Array> {
  return {
    ...sceneArchive(paks, "pakchunk0-WindowsNoEditor", scenes),
    [`${paks}\\pakchunk0-WindowsNoEditor.pak`]: pakFile([
      { path: "SB/Content/Localization/Game/en/Game.locres", data: locresFile(texts, 4), oodleBlockSize: 4096 },
      { path: "SB/Content/Localization/Game/fr/Game.locres", data: locresFile(french, 4), oodleBlockSize: 4096 },
    ]),
  };
}
