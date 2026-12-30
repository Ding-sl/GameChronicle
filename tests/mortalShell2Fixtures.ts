/** Fictional Mortal Shell II files, written in the game's formats (see docs/mortal-shell-2.md). */
import { binaryStruct, gvasFile, int, ioStore, locresFile, pakFile, props, tag, Writer, type TypeName } from "./unrealFixtures";

const NONE = 0xffffffff;
const UNIX_EPOCH_MS = 62_135_596_800_000n;
const TICKS_PER_MS = 10_000n;

// --- Save

export interface SaveFixture {
  savedAtSec: number;
  playtimeSec: number;
  cycle?: number;
  deaths?: number;
  level?: number;
  storyTags?: string[];
  places?: string[];
  cleansedPlaces?: string[];
  equipment?: string[];
  /** Listed by the save, but not obtained. */
  locked?: string[];
  memories?: string[];
  respawnPlace?: string;
}

const names = (name: string, list: string[]) => {
  const w = new Writer().i32(list.length);
  for (const item of list) w.fstring(item);
  return tag(name, ["ArrayProperty", ["NameProperty"]], w.done());
};
const map = (name: string, key: TypeName, value: TypeName, entries: [Uint8Array, Uint8Array][]) => {
  const w = new Writer().i32(0).i32(entries.length);
  for (const [k, v] of entries) w.bytes(k).bytes(v);
  return tag(name, ["MapProperty", key, value], w.done());
};
const text = (s: string) => new Writer().fstring(s).done();
const float = (value: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setFloat32(0, value, true);
  return b;
};

const saveObject = (className: string, body: Uint8Array) =>
  new Writer().fstring(`/Game/Sparta/${className}.${className}`).zeros(16).u32(0).u8(0).bytes(body).u32(0).done();

/** A save holding these objects, by class name, and nothing else. */
export function saveOf(...objects: [className: string, body: Uint8Array][]): Uint8Array {
  const w = new Writer().bytes(gvasFile("/Script/Sparta.SpartaSaveGame", props())).u32(1).i32(objects.length);
  for (const object of objects) w.bytes(saveObject(...object));
  return w.done();
}

/** A `WorldState_<slot>.sav`. */
export function saveFile(f: SaveFixture): Uint8Array {
  const ticks = new Uint8Array(8);
  new DataView(ticks.buffer).setBigInt64(0, (BigInt(f.savedAtSec) * 1000n + UNIX_EPOCH_MS) * TICKS_PER_MS, true);
  const tagKey = (name: string) => props(tag("TagName", ["NameProperty"], text(name)));
  const objects = [
    saveObject("BP_Unused_C", props(int("Unused", 1))),
    saveObject(
      "BP_SpartaPlayerSaveObject_C",
      props(
        binaryStruct("LastSaveDateTime", "DateTime", ticks),
        tag("TotalPlayTimeSeconds", ["FloatProperty"], float(f.playtimeSec)),
        ...(f.cycle ? [int("NewGamePlus", f.cycle)] : []),
        ...(f.deaths ? [int("TotalDeaths", f.deaths)] : []),
        names("UnlockedLandingAreas", f.places ?? []),
        ...(f.cleansedPlaces ? [names("CleansedLandingAreas", f.cleansedPlaces)] : []),
        map("EquipmentUnlockState", ["StructProperty", ["GameplayTag"]], ["BoolProperty"], [
          ...(f.equipment ?? []).map((t): [Uint8Array, Uint8Array] => [tagKey(t), Uint8Array.of(1)]),
          ...(f.locked ?? []).map((t): [Uint8Array, Uint8Array] => [tagKey(t), Uint8Array.of(0)]),
        ]),
      ),
    ),
    saveObject(
      "BPSO_QuestLogComponent_C",
      props(
        binaryStruct("NarrativeTags", "GameplayTagContainer", (f.storyTags ?? []).reduce((w, t) => w.fstring(t), new Writer().i32(f.storyTags?.length ?? 0)).done()),
      ),
    ),
    saveObject("BPSO_Progression_C", props(int("CurrentLevel", f.level ?? 1))),
    saveObject("BPSO_ShellMemories_C", props(names("MemoriesWatched", f.memories ?? []))),
  ];
  const actors = map("ActorNames", ["NameProperty"], ["StructProperty", ["ActorNameMap"]], [
    [text("Sparta_Player"), props(map("Map", ["NameProperty"], ["NameProperty"], [[text("RespawnPlayerStart"), text(f.respawnPlace ?? "None")]]))],
  ]);
  const w = new Writer().bytes(gvasFile("/Script/Sparta.SpartaSaveGame", props(actors))).u32(1).i32(objects.length);
  for (const object of objects) w.bytes(object);
  return w.done();
}

// --- Assets

/** Collects the names of an asset while its data is written. */
export class Names {
  readonly list: string[] = [];
  index(name: string): number {
    const at = this.list.indexOf(name);
    return at >= 0 ? at : this.list.push(name) - 1;
  }
  /** A name as written in an export's data. */
  fname(name: string): Uint8Array {
    return new Writer().i32(this.index(name)).i32(0).done();
  }
  tableText(table: string, key: string): Uint8Array {
    return new Writer().u32(0).u8(11).bytes(this.fname(`/Game/Text/${table}.${table}`)).fstring(key).done();
  }
}

export const assetText = (key: string, source: string) => new Writer().u32(8).u8(0).fstring("").fstring(key).fstring(source).done();
const EMPTY_TEXT = new Writer().u32(0).u8(0xff).i32(0).done();

export interface ExportFixture {
  name: string;
  outer?: number;
  data: Uint8Array;
}

/** An asset holding these exports. */
export function packageFile(table: Names, exports: ExportFixture[]): Uint8Array {
  const exportNames = exports.map((e) => table.index(e.name));
  const strings = table.list.map((name) => new TextEncoder().encode(name));
  const nameTable = new Writer().u32(strings.length).u32(strings.reduce((n, s) => n + s.length, 0)).zeros(8 + strings.length * 8);
  for (const s of strings) nameTable.u8(s.length >> 8).u8(s.length & 0xff);
  for (const s of strings) nameTable.bytes(s);
  const exportsAt = 60 + nameTable.size;
  const headerSize = exportsAt + exports.length * 72;
  const w = new Writer().u32(0).u32(headerSize).zeros(24).u32(exportsAt).u32(headerSize).zeros(20).bytes(nameTable.done());
  let at = 0;
  exports.forEach(({ outer, data }, i) => {
    w.u64(at).u64(data.length).u32(exportNames[i]).u32(0);
    if (outer === undefined) w.u32(NONE).u32(NONE);
    else w.u32(outer).u32(0);
    w.zeros(40);
    at += data.length;
  });
  for (const { data } of exports) w.bytes(data);
  return w.done();
}

export interface NodeFixture {
  /** Who speaks, by internal name. */
  owner?: string;
  line?: string;
  /** Key of the shown name, in the table of characters or of shells. */
  speaker?: [table: string, key: string];
  /** Numbers of the nodes that may follow; none: the dialogue ends there. */
  next?: number[];
  tags?: string[];
  /** Only leads to `next[0]`. */
  isProxy?: boolean;
  hasCondition?: boolean;
  /** Also holds an event for which no object was chosen. */
  hasEmptyEvent?: boolean;
}

/** A key as the engine makes them for a text written in an asset. */
const textKey = (n: number) => n.toString(16).toUpperCase().padStart(32, "0");

/** A `Dlg_*.uasset`: a start node leading to node 0, then these nodes. */
export function dialogueAsset(id: string, nodes: NodeFixture[]): Uint8Array {
  const table = new Names();
  const exports: ExportFixture[] = [];
  // The root, the start, the nodes, then the events they refer to.
  const nodeObject = (node: number) => 2 + node;
  const events: ExportFixture[] = [];
  const links = (next: number[]) => {
    const w = new Writer();
    if (next.length > 0) w.i32(next.length);
    for (const target of next) {
      w.u8(0x80).u8(0x0f);
      if (target === 0) w.u8(0x15);
      else w.u8(0x14).i32(target);
      w.i32(0).u8(1).bytes(EMPTY_TEXT).i32(0);
    }
    return w.bytes(Uint8Array.of(0, 0, 0, 0, 5, 0)).done();
  };
  const nodeEvents = ({ tags = [], hasEmptyEvent }: NodeFixture) => {
    const w = new Writer();
    if (tags.length > 0 || hasEmptyEvent) w.i32(tags.length + (hasEmptyEvent ? 1 : 0));
    if (hasEmptyEvent) w.bytes(Uint8Array.of(0x80, 0x13, 0xfd, 1, 9));
    for (const recorded of tags) {
      events.push({
        name: `BP_DE_AddNarrativeTag_C_${events.length}`,
        outer: 0,
        data: new Writer().u8(0).u8(3).u8(0).u8(3).bytes(table.fname(recorded)).zeros(4).done(),
      });
      w.bytes(Uint8Array.of(0x80, 0x13, 0xfd, 0, 9)).i32(nodeObject(nodes.length) + events.length);
    }
    return w.done();
  };
  const nodeData = (node: NodeFixture, number: number) => {
    const { owner, line, speaker, next = [], hasCondition } = node;
    const w = new Writer().u8(1).u8(1);
    if (speaker) w.bytes(table.tableText(...speaker));
    if (line) w.bytes(assetText(textKey(number + 1), line));
    if (owner) w.bytes(table.fname(owner));
    if (hasCondition) w.i32(1).bytes(Uint8Array.of(0x80, 0x1f, 0xfd, 0x27, 0x0b, 1, 1)).i32(2);
    return w.bytes(nodeEvents(node)).zeros(16).bytes(links(next)).done();
  };
  const root = new Writer().zeros(6).i32(1).i32(2).i32(nodes.length);
  nodes.forEach((_, i) => root.i32(nodeObject(i) + 1));
  exports.push({ name: id, data: root.zeros(4).done() });
  exports.push({ name: "DlgNode_Start_0", outer: 0, data: new Writer().zeros(16).bytes(links([0])).done() });
  nodes.forEach((node, i) => {
    const isEnd = !node.isProxy && (node.next ?? []).length === 0 && !node.line;
    exports.push({
      name: `DlgNode_${node.isProxy ? "Proxy" : isEnd ? "End" : "Speech"}_${i}`,
      outer: 0,
      data: node.isProxy ? new Writer().u8(0).u8(3).i32(node.next![0]).bytes(nodeEvents(node)).zeros(8).done() : nodeData(node, i),
    });
  });
  return packageFile(table, [...exports, ...events]);
}

/** A record that gives a name to the tags it holds (`CD_*`, `ID_*`). */
export function recordAsset(tags: string[], table: string, key: string): Uint8Array {
  const n = new Names();
  const data = new Writer().u8(1).u8(1).bytes(n.tableText(table, key));
  for (const t of tags) data.bytes(n.fname(t));
  return packageFile(n, [{ name: "Record", data: data.done() }]);
}

/** The table of shell memories; a row without a title is a later part of the memory before it. */
export function memoriesAsset(rows: { row: string; shell: string; title?: string }[]): Uint8Array {
  const n = new Names();
  const data = new Writer().i32(rows.length);
  rows.forEach(({ row, shell, title }, i) => {
    data.bytes(n.fname(row)).u8(0).u8(3).bytes(n.fname(shell));
    data.bytes(title ? assetText(textKey(0xa0 + i), title) : EMPTY_TEXT).zeros(8);
  });
  return packageFile(n, [{ name: "DT_ShellMemories", data: data.done() }]);
}

/** The world's map, with an object for each place. */
export function worldAsset(places: [place: string, key: string][]): Uint8Array {
  const n = new Names();
  n.index("PersistentLevel");
  n.index("BP_LandingArea_C");
  return packageFile(
    n,
    places.map(([place, key], i) => ({
      name: `BP_LandingArea_C_${i}`,
      data: new Writer().u8(1).u8(1).bytes(n.fname(place)).bytes(n.tableText("ST_Core_LandingAreaNames", key)).done(),
    })),
  );
}

// --- Archives

/** The game's `Paks` folder, with these assets and these texts, by table then key. */
export function gameFiles(paks: string, assets: Record<string, Uint8Array>, texts: Record<string, Record<string, string>>): Record<string, Uint8Array> {
  const { utoc, ucas } = ioStore(assets);
  return {
    [`${paks}\\pakchunk0-Windows.utoc`]: utoc,
    [`${paks}\\pakchunk0-Windows.ucas`]: ucas,
    [`${paks}\\pakchunk0-Windows.pak`]: pakFile([
      { path: "MortalShell2/Content/Localization/Game/en/Game.locres", data: locresFile(texts), oodleBlockSize: 4096 },
    ]),
  };
}
