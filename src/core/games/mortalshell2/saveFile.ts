/**
 * Mortal Shell II's save (`WorldState_<slot>.sav`): story tags, places reached, equipment,
 * shell memories, deaths and playtime. See docs/mortal-shell-2.md.
 */
import { Reader, readGvas, readProps, type GvasProps, type GvasValue } from "../unreal/gvas";

export const SAVE_CLASS = "/Script/Sparta.SpartaSaveGame";
const PLAYER_OBJECT = "BP_SpartaPlayerSaveObject_C";
const STORY_OBJECT = "BPSO_QuestLogComponent_C";
const LEVEL_OBJECT = "BPSO_Progression_C";
const MEMORIES_OBJECT = "BPSO_ShellMemories_C";
const PLAYER_ACTOR = "Sparta_Player";
const NO_NAME = "None";
const TICKS_PER_MS = 10_000n;
/** 1 January 1970 in milliseconds since the year 1, where the engine's dates start. */
const UNIX_EPOCH_MS = 62_135_596_800_000n;

export interface MortalShellSave {
  savedAtMs: number;
  /** Time played, New Game+ after New Game+. */
  playtimeSec: number;
  /** 0 for the first run, then the number of the New Game+. */
  cycle: number;
  /** Deaths since the first run. */
  deaths: number;
  level?: number;
  /** What the story recorded, in the order it happened (`Dialogue.Gorf.1stMeet`). */
  storyTags: string[];
  /** Internal names of the places reached. */
  places: string[];
  /** Those of them that were cleansed. */
  cleansedPlaces: string[];
  /** Tags of the weapons, sidearms, seals and shells obtained. */
  equipment: string[];
  /** Internal names of the shell memories seen (`TheRash_1`). */
  memories: string[];
  /** Internal name of the place where the player comes back. */
  respawnPlace?: string;
}

const isProps = (value: GvasValue): value is GvasProps =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Uint8Array);

/** A property the game leaves out when it has its default value; one that could not be read is an error. */
function optional(props: GvasProps, name: string): GvasValue {
  if (name in props && props[name] === undefined) throw new Error(`Mortal Shell II save: ${name} not read`);
  return props[name];
}

function numberOf(props: GvasProps, name: string): number | undefined {
  const value = optional(props, name);
  if (value !== undefined && typeof value !== "number") throw new Error(`Mortal Shell II save: ${name} is not a number`);
  return value;
}

function listOf(props: GvasProps, name: string): GvasValue[] {
  const value = optional(props, name);
  if (value !== undefined && !Array.isArray(value)) throw new Error(`Mortal Shell II save: ${name} is not a list`);
  return value ?? [];
}

function stringsOf(props: GvasProps, name: string): string[] {
  return listOf(props, name).map((item) => {
    if (typeof item !== "string") throw new Error(`Mortal Shell II save: ${name} does not hold names`);
    return item;
  });
}

/** The value of a map at a key, for maps read as `[key, value]` pairs. */
const entryOf = (map: GvasValue, key: string): GvasValue =>
  Array.isArray(map) ? map.find((e): e is GvasValue[] => Array.isArray(e) && e[0] === key)?.[1] : undefined;

/** The objects written after the save's own properties, by class name; the first of each class. */
function readObjects(r: Reader, wanted: ReadonlySet<string>): Map<string, GvasProps> {
  const objects = new Map<string, GvasProps>();
  r.u32();
  const count = r.count();
  for (let i = 0; i < count; i++) {
    const className = r.fstring().split(".").pop() ?? "";
    r.take(16); // GUID
    r.u32();
    r.u8();
    const props = readProps(r);
    r.u32();
    if (wanted.has(className) && !objects.has(className)) objects.set(className, props);
  }
  return objects;
}

/** `EquipmentUnlockState`: pairs of a tag and whether it is unlocked. */
function unlockedTags(state: GvasValue[]): string[] {
  const tags: string[] = [];
  for (const entry of state) {
    const [key, isUnlocked] = Array.isArray(entry) ? entry : [];
    if (!isProps(key) || typeof isUnlocked !== "boolean") throw new Error("Mortal Shell II save: equipment not read");
    if (isUnlocked && typeof key.TagName === "string") tags.push(key.TagName);
  }
  return tags;
}

function respawnPlace(props: GvasProps): string | undefined {
  const player = entryOf(props.ActorNames, PLAYER_ACTOR);
  const place = isProps(player) ? entryOf(player.Map, "RespawnPlayerStart") : undefined;
  return typeof place === "string" && place !== NO_NAME ? place : undefined;
}

export function readSave(bytes: Uint8Array): MortalShellSave {
  const { className, props, end } = readGvas(bytes);
  if (className !== SAVE_CLASS) throw new Error(`Not a Mortal Shell II save: ${className}`);
  const objects = readObjects(
    new Reader(bytes, end),
    new Set([PLAYER_OBJECT, STORY_OBJECT, LEVEL_OBJECT, MEMORIES_OBJECT]),
  );
  const player = objects.get(PLAYER_OBJECT);
  if (!player) throw new Error("Mortal Shell II save without its player");
  const savedAt = optional(player, "LastSaveDateTime");
  const playtimeSec = numberOf(player, "TotalPlayTimeSeconds");
  if (typeof savedAt !== "bigint" || playtimeSec === undefined) throw new Error("Mortal Shell II save without date or playtime");
  const story = objects.get(STORY_OBJECT);
  const places = stringsOf(player, "UnlockedLandingAreas");
  // Absent, it is a story not begun; later on, one this reader no longer finds.
  if (!story && places.length > 0) throw new Error("Mortal Shell II save without its story");
  return {
    savedAtMs: Number(savedAt / TICKS_PER_MS - UNIX_EPOCH_MS),
    playtimeSec,
    cycle: numberOf(player, "NewGamePlus") ?? 0,
    deaths: numberOf(player, "TotalDeaths") ?? 0,
    level: numberOf(objects.get(LEVEL_OBJECT) ?? {}, "CurrentLevel"),
    storyTags: stringsOf(story ?? {}, "NarrativeTags"),
    places,
    cleansedPlaces: stringsOf(player, "CleansedLandingAreas"),
    equipment: unlockedTags(listOf(player, "EquipmentUnlockState")),
    memories: stringsOf(objects.get(MEMORIES_OBJECT) ?? {}, "MemoriesWatched"),
    respawnPlace: respawnPlace(props),
  };
}
