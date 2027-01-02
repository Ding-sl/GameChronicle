/** Made-up saves, profile and texts of The Long Dark, written the way the game lays them out. */

const utf8 = (text: string) => new TextEncoder().encode(text);

/** LZF data made of literal runs only. */
export function lzfStored(data: Uint8Array): Uint8Array {
  const parts: number[] = [];
  for (let at = 0; at < data.length; at += 32) {
    const run = data.subarray(at, at + 32);
    parts.push(run.length - 1, ...run);
  }
  return Uint8Array.from(parts);
}

export const packed = (value: unknown) => lzfStored(utf8(typeof value === "string" ? value : JSON.stringify(value)));

const base64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));

/** Signed CRC-32 of a counter's name, the game's key for it. */
function counterKey(name: string): number {
  let crc = 0xffffffff;
  for (const byte of utf8(name)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc;
}

export const statistics = (counters: Record<string, number> = {}) => ({
  m_StatsDictionary: Object.fromEntries(Object.entries(counters).map(([name, value]) => [counterKey(name), String(value)])),
});

export interface PageFixture {
  day: number;
  /** `[place, region]` text keys. */
  places?: [string, string][];
  afflictions?: string[];
  rest?: number;
  health?: [number, number];
  note?: string;
}

/** Without the values equal to their default, as the game leaves them out. */
export const dayPage = ({ day, places = [], afflictions, rest, health = [80, 100], note }: PageFixture) => ({
  m_DayNumber: day,
  m_Notes: note,
  m_HoursRested: rest,
  m_ConditionLow: health[0],
  m_ConditionHigh: health[1],
  m_Afflictions: afflictions,
  m_LocationLocIDs: places.map(([place]) => place),
  m_RegionLocIDs: places.map(([, region]) => region),
});

export interface SaveFixture {
  /** Local time, as the game writes it. */
  savedAt: string;
  hours: number;
  seed?: number;
  gameMode?: string;
  /** Of the story. */
  episode?: string;
  name?: string;
  difficulty?: string;
  pages?: PageFixture[];
  today?: PageFixture;
  notes?: string;
  counters?: Record<string, number>;
  missions?: object[];
  objectives?: object[];
  items?: string[];
  place?: string;
}

/** The parts of the save's `global`, each a text that holds JSON. */
export function globalParts(save: SaveFixture): Record<string, unknown> {
  const { hours, seed = 0x0a1b2c3d, difficulty = "Voyageur", pages = [], today, notes, counters, missions = [], objectives = [], items = [], place } = save;
  const day = today?.day ?? Math.floor(hours / 24) + 1;
  const text = JSON.stringify;
  return {
    m_TimeOfDay_Serialized: text({ m_HoursPlayedNotPausedProxy: hours, m_UniStormDayNumberProxy: day }),
    m_GameManagerSerialized: text({ m_SceneTransitionDataSerialized: text({ m_GameRandomSeed: seed, m_Location: place }) }),
    m_LogSerialized: text({
      m_GeneralNotes: notes,
      m_LogDayInfoList: pages.map(dayPage),
      m_TodayLogDayInfo: today && { ...dayPage(today), m_DayNumber: undefined },
      m_DayToLogEndOfDayInfo: today?.day,
    }),
    m_PanelStatsSerialized: text(statistics(counters)),
    m_ExperienceModeManagerSerialized: text({ m_CurrentModeType: difficulty }),
    m_StoryMissionDataSerialized: text({ m_MissionInfo: missions, m_ObjectiveInfo: objectives }),
    m_Inventory_Serialized: text({ m_SerializedItems: items.map((name) => ({ m_PrefabName: name, m_SerializedGear: "{}" })) }),
  };
}

export function saveFile(save: SaveFixture, global: Record<string, unknown> | string = globalParts(save)): Uint8Array {
  return packed({
    m_InternalName: "slot",
    m_DisplayName: save.name ?? "Brynja",
    m_Timestamp: save.savedAt,
    m_GameMode: save.gameMode ?? "SANDBOX",
    m_Episode: save.episode,
    m_Version: 100,
    m_Dict: { boot: base64(packed({})), global: base64(packed(global)) },
  });
}

/** The same save in the layout of older versions: byte lists, null lists, bare number keys. */
export function olderSaveFile(save: SaveFixture): Uint8Array {
  const parts = globalParts(save);
  const older = {
    ...parts,
    m_GameManagerSerialized: JSON.stringify({ m_GameRandomSeed: save.seed ?? 0x0a1b2c3d, m_Best: 0 }).replace('"m_Best":0', '"m_Best":-Infinity'),
    m_PanelStatsSerialized: String(parts.m_PanelStatsSerialized).replace(/"(-?\d+)":/g, "$1:"),
    m_LogSerialized: String(parts.m_LogSerialized).replaceAll("[]", "null"),
  };
  return packed({
    m_Name: "slot",
    m_BaseName: null,
    m_DisplayName: save.name ?? "Brynja",
    m_Timestamp: save.savedAt,
    m_GameMode: save.gameMode ?? "STORY",
    m_Episode: save.episode ?? "One",
    m_Dict: { boot: [...packed({})], global: [...packed(older)] },
  });
}

export interface RecordFixture {
  endedAt: string;
  hours: number;
  name?: string;
  difficulty?: string;
  cause?: string;
  pages?: PageFixture[];
  notes?: string;
  counters?: Record<string, number>;
  endRegion?: string;
}

export const survivalRecord = ({ endedAt, hours, name = "Brynja", difficulty = "Voyageur", cause, pages = [], notes, counters, endRegion }: RecordFixture) => ({
  m_SandboxName: name,
  m_ElapsedHours: hours,
  m_EndDate: endedAt,
  m_EndRegion: endRegion,
  m_ExperienceModeType: difficulty,
  m_CauseOfDeathLocId: cause,
  m_GeneralNotes: notes,
  m_LogDayInfoList: pages.map(dayPage),
  m_Stats: statistics(counters),
});

/** The profile also holds values that standard JSON refuses. */
export const profileFile = (records: object[]) =>
  packed(`{"m_BestTime":Infinity,"m_SandboxRecords":${JSON.stringify(records)}}`);

/** Bytes written one after the other, numbers in the order Unity gives them. */
class Writer {
  readonly bytes: number[] = [];

  number(value: number, size: number, isLittleEndian = true): this {
    const bytes = Array.from({ length: size }, (_, i) => Math.floor(value / 256 ** i) & 0xff);
    this.bytes.push(...(isLittleEndian ? bytes : bytes.reverse()));
    return this;
  }

  raw(bytes: Iterable<number>): this {
    for (const byte of bytes) this.bytes.push(byte);
    return this;
  }

  name(text: string): this {
    return this.raw([...utf8(text), 0]);
  }

  align(size: number): this {
    while (this.bytes.length % size) this.bytes.push(0);
    return this;
  }

  text(text: string): this {
    const bytes = utf8(text);
    return this.number(bytes.length, 4).raw(bytes).align(4);
  }
}

/** An LZ4 block of literals only. */
function lz4Stored(data: number[]): number[] {
  if (data.length < 15) return [data.length << 4, ...data];
  const rest = data.length - 15;
  return [0xf0, ...Array<number>(Math.floor(rest / 255)).fill(255), rest % 255, ...data];
}

function textTable(name: string, texts: Record<string, string>): number[] {
  const table = new Writer().raw(Array(28).fill(0)).text(name).number(Object.keys(texts).length, 4);
  for (const [key, text] of Object.entries(texts)) table.text(key).number(1, 4).text(text).raw(Array(16).fill(0));
  return table.number(0, 4).bytes;
}

const BLOCK_SIZE = 200;

/** The bundle of the game's texts: one table per language, by the game's name for it. */
export function textsBundle(languages: Record<string, Record<string, string>>): Uint8Array {
  const tables = [[...textTable("Settings", {}), ...Array<number>(80).fill(0)], ...Object.entries(languages).map(([name, texts]) => textTable(name, texts))];
  const lists = new Writer().name("6000.0").number(19, 4).number(1, 1);
  lists.number(2, 4);
  lists.number(114, 4).raw(Array(3 + 32).fill(0));
  lists.number(1, 4).number(4, 4).raw(Array(32 + 4).fill(0)).number(2, 4).raw(Array(8).fill(0));
  lists.number(142, 4).raw(Array(3 + 16).fill(0));
  lists.number(0, 4).number(0, 4).number(0, 4);
  lists.number(tables.length + 1, 4);
  const data = new Writer().raw(Array(16).fill(0));
  lists.align(4).number(1, 8).number(0, 8).number(16, 4).number(1, 4);
  for (const [i, table] of tables.entries()) {
    data.align(8);
    lists.align(4).number(i + 2, 8).number(data.bytes.length, 8).number(table.length, 4).number(0, 4);
    data.raw(table);
  }
  const dataStart = Math.ceil((48 + lists.bytes.length) / 16) * 16;
  const file = new Writer().raw(Array(8).fill(0)).number(22, 4, false).number(0, 8, false);
  file.number(lists.bytes.length, 4, false).number(dataStart + data.bytes.length, 8, false).number(dataStart, 8, false).number(0, 8, false);
  file.raw(lists.bytes).align(16).raw(data.bytes);

  const blocks: number[][] = [];
  for (let at = 0; at < file.bytes.length; at += BLOCK_SIZE) blocks.push(file.bytes.slice(at, at + BLOCK_SIZE));
  const packedBlocks = blocks.map((block, i) => (i % 2 ? block : lz4Stored(block)));
  const list = new Writer().raw(Array(16).fill(0)).number(blocks.length, 4, false);
  blocks.forEach((block, i) => list.number(block.length, 4, false).number(packedBlocks[i].length, 4, false).number(i % 2 ? 0 : 3, 2, false));
  list.number(1, 4, false).number(0, 8, false).number(file.bytes.length, 8, false).number(4, 4, false).name("CAB-made-up");
  const packedList = lz4Stored(list.bytes);
  const bundle = new Writer().name("UnityFS").number(8, 4, false).name("5.x.x").name("6000.0").number(0, 8, false);
  bundle.number(packedList.length, 4, false).number(list.bytes.length, 4, false).number(0x243, 4, false).align(16);
  bundle.raw(packedList).align(16);
  for (const block of packedBlocks) bundle.raw(block);
  return Uint8Array.from(bundle.bytes);
}
