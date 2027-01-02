/** Small made-up Starfield files: saves, plugins and their text archives. */
import { deflateSync } from "node:zlib";
import { compressed, record, sub, text, u16, u32, wstr, zstr } from "./skyrimFixtures";

export const SAVES = "H:\\Documents\\My Games\\Starfield\\Saves";
export const GAME = "G:\\Starfield";
export const DATA = `${GAME}\\Data`;
export const BACKUPS = "A:\\backups\\starfield";
export const ID = "0A1B2C3D";

const u64 = (n: number) => [...u32(n), ...u32(0)];
const f32 = (n: number) => [...new Uint8Array(new Float32Array([n]).buffer)];
const ref = (id: number) => [(id >> 16) & 0xff, (id >> 8) & 0xff, id & 0xff];
const vsval = (n: number) => (n < 0x40 ? [n << 2] : n < 0x4000 ? u16((n << 2) | 1) : u32((n << 2) | 2));

/** Reference to a form of Starfield.esm. */
export const base = (objectId: number) => 0x400000 | objectId;
/** Reference to the n-th form id of the save's table, from 1. */
export const listed = (n: number) => n;

const SAID = 0x40000000;

export const line = (refId: number, isSaid = true) => change(7, refId, isSaid ? SAID : 0x80000000, [refId], []);

export interface QuestFixture {
  ref: number;
  flags?: number;
  stages?: number[];
  objectives?: [index: number, state: number][];
  roles?: [id: number, form: number, base?: number][];
  rank?: number;
  /** Bytes nothing explains, at the end. */
  extra?: number[];
}

/** A quest with every block its record may have. */
export function quest({ ref: refId, flags = 1, stages = [], objectives = [], roles = [], rank = 0, extra = [] }: QuestFixture): number[] {
  const data = [
    ...Array(6).fill(0), ...u32(flags), ...u32(7),
    ...vsval(stages.length + 1), ...stages.flatMap((s) => [...u16(s), 1]), ...u16(999), 0,
    ...vsval(objectives.length), ...objectives.flatMap(([index, state]) => [...u32(index), ...u32(state), ...u32(0)]),
    // Roles: 1 reference, a plain role, one made for the quest, 1 more; the event that started it.
    0, ...u16(1), ...u32(2), ...u32(1), 0, ...u32(2), 1, ...u32(1), ...u32(9), 1, ...u32(1), ...u32(1), ...u32(2), ...u32(3), ...u32(5), ...u32(1),
    ...u32(0), ...vsval(1), ...u32(1), ...vsval(roles.length), ...roles.flatMap(([id]) => [...u32(id), ...u32(0)]), ...vsval(1), ...u32(0), ...u16(0), 0,
    4, 1, ...u32(1), ...u32(2), ...vsval(rank), ...extra,
  ];
  const refs = [refId, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...roles.flatMap(([, form, from = 0]) => [form, from]), 0];
  return change(8, refId, 0xff000007, refs, data);
}

/** A place; `level` 0 for what is only seen from orbit. */
export const place = (refId: number, hour: number, level = 10, extra: number[] = []) =>
  change(36, refId, 0x1f000001, [refId], [
    ...Array(6).fill(0), 1, 1, ...vsval(3), ...vsval(300),
    ...u32(hour + 5), ...u32(0), ...u32(hour), ...u32(level),
    ...vsval(9), 0b101, 0b1, ...f32(1), ...f32(2), ...f32(3), ...vsval(0), ...extra,
  ]);

export const player = (forms: number[]) => change(1, base(0x14), 0x80008000, [base(0x14), ...forms, ...forms], [1, 2, 3]);

interface Change {
  type: number;
  bytes: number[];
}
const changes = new WeakMap<number[], Change>();

function change(type: number, refId: number, changeFlags: number, refs: number[], data: number[]): number[] {
  const bytes = [0x02 | 0x08 | 0x20, ...ref(refId), ...u32(changeFlags), ...vsval(refs.length), ...vsval(data.length), ...refs.flatMap(ref), ...data];
  changes.set(bytes, { type, bytes });
  return bytes;
}

export interface SaveFixture {
  version?: number;
  level?: number;
  location?: string;
  plugins?: string[];
  medium?: string[];
  formIds?: number[];
  changes?: number[][];
  statistics?: Record<string, number>;
  chunkSize?: number;
}

export function save({
  version = 143, level = 3, location = "Fjell - Fjell", plugins = ["Starfield.esm"], medium = [], formIds = [], changes: forms = [], statistics = {}, chunkSize = 0x40000,
}: SaveFixture = {}): Uint8Array {
  const header = [
    ...u32(27), version, ...u32(4), ...wstr("Brynja"), ...u32(level), ...wstr(location), ...wstr("0d.3h.40m"), ...wstr("HumanRace"), ...u16(1), ...f32(0), ...f32(0), ...u64(0),
  ];
  const named = (name: string) => [...wstr(name), 0];
  const lists = [
    plugins.length, ...plugins.flatMap(named),
    // A Creation says more about itself.
    ...u16(1), ...wstr("Tiny.esm"), 1, ...wstr("Tiny"), ...wstr("TM_1"), ...wstr("0"), 1,
    ...u32(medium.length), ...medium.flatMap(named), ...u16(1),
  ];
  const start = [...text("SFS_SAVEGAME"), ...u32(header.length), ...header, version, ...wstr("1.16"), ...wstr("1.16"), ...u16(lists.length), ...u16(0), ...lists];
  const names = Object.keys(statistics);
  const counters = Object.values(statistics).flatMap((value) => [0, ...u32(value)]);
  const globals = [...u32(0), ...u32(5), ...u32(1), ...vsval(names.length), ...names.flatMap((_, i) => u16(i)), ...u32(counters.length + 4), ...u32(names.length), ...counters];
  const known = forms.map((f) => changes.get(f)!);
  // The game writes the records type after type.
  const types = [...new Set(known.map((c) => c.type))];
  const records = types.flatMap((type) => known.filter((c) => c.type === type).flatMap((c) => c.bytes));
  const directory = [...vsval(types.length), ...types.flatMap((type) => [type, ...vsval(known.filter((c) => c.type === type).length)])];
  const strings = [...u16(names.length), ...names.flatMap(wstr)];
  const globalsAt = start.length + 100;
  const recordsAt = globalsAt + globals.length;
  const directoryAt = recordsAt + records.length;
  const idsAt = directoryAt + directory.length + strings.length;
  const table = Array(25).fill(0);
  Object.assign(table, { 0: idsAt, 2: globalsAt, 4: recordsAt, 5: directoryAt, 6: 2, 9: forms.length, 11: directoryAt });
  return pack([...start, ...table.flatMap(u32), ...globals, ...records, ...directory, ...strings, ...u32(formIds.length), ...formIds.flatMap(u32)], chunkSize);
}

/** The container: chunks aligned to 16 bytes, stored as they are when zlib does not shrink them. */
export function pack(body: number[], chunkSize = 0x40000): Uint8Array {
  const chunks: number[][] = [];
  for (let at = 0; at < body.length; at += chunkSize) {
    const plain = body.slice(at, at + chunkSize);
    const packed = [...deflateSync(Uint8Array.from(plain))];
    chunks.push(packed.length < plain.length ? packed : plain);
  }
  const aligned = (n: number) => Math.ceil(n / 16) * 16;
  const first = aligned(0x48 + chunks.length * 4);
  const head = [
    ...text("BCPS"), ...u32(1), ...u64(0x48), ...u64(0), ...u64(first), ...u64(body.length), ...u64(0), ...u64(chunkSize), ...u64(16), ...u32(0), ...text("ZIP "),
    ...chunks.flatMap((c) => u32(c.length)),
  ];
  const pad = (bytes: number[]) => [...bytes, ...Array(aligned(bytes.length) - bytes.length).fill(0)];
  return Uint8Array.from([...pad(head), ...chunks.flatMap(pad)]);
}

export const saveName = (kind: string, minutes: number, date: string, { universe = 0, id = ID, level = 3, mark = "_" } = {}) =>
  `${kind}_${id}${mark}4272796E6A61_${String(Math.floor(minutes / 60)).padStart(4, "0")}${String(minutes % 60).padStart(2, "0")}_${date}_${level}_${universe}_4`;

const group = (label: number[], type: number, content: number[]) => [...text("GRUP"), ...u32(24 + content.length), ...label, ...u32(type), ...Array(8).fill(0), ...content];
const top = (type: string, content: number[]) => group(text(type), 0, content);

/** Texts of a localized plugin: each call gives the id of a new one. */
function textTables() {
  const tables: Record<string, [number, string][]> = { en: [], fr: [] };
  let next = 1;
  const add = (en: string, fr?: string) => {
    tables.en.push([next, en]);
    if (fr) tables.fr.push([next, fr]);
    return u32(next++);
  };
  return { tables, add };
}

function stringTable(entries: [number, string][], isLengthPrefixed: boolean): number[] {
  const directory: number[] = [];
  const data: number[] = [];
  for (const [id, s] of entries) {
    directory.push(...u32(id), ...u32(data.length));
    data.push(...(isLengthPrefixed ? u32(text(s).length + 1) : []), ...zstr(s));
  }
  return [...u32(entries.length), ...u32(data.length), ...directory, ...data];
}

/** BA2 archive of version 2; every other file is packed. */
export function ba2(files: Record<string, number[]>): Uint8Array {
  const names = Object.keys(files);
  const contents = names.map((name, i) => {
    const plain = files[name];
    const packed = [...deflateSync(Uint8Array.from(plain))];
    return i % 2 ? { stored: packed, packedSize: packed.length, size: plain.length } : { stored: plain, packedSize: 0, size: plain.length };
  });
  let at = 32 + names.length * 36;
  const entries = contents.flatMap(({ stored, packedSize, size }) => {
    const entry = [...u32(0), ...text("ext\0"), ...u32(0), ...u32(0), ...u64(at), ...u32(packedSize), ...u32(size), ...u32(0)];
    at += stored.length;
    return entry;
  });
  return Uint8Array.from([...text("BTDX"), ...u32(2), ...text("GNRL"), ...u32(names.length), ...u64(at), ...u64(1), ...entries, ...contents.flatMap((c) => c.stored), ...names.flatMap(wstr)]);
}

/** Forms of the made-up Starfield.esm. */
export const F = {
  ulf: 0x100, guard: 0x101, sigrid: 0x102,
  station: 0x200, stationHall: 0x201, ship: 0x202, orbit: 0x203,
  piloting: 0x300, empath: 0x301, soldier: 0x302, magazine: 0x303,
  relay: 0x500, relayScene: 0x510, relayLater: 0x511, crowd: 0x600, crowdScene: 0x610, inn: 0x620, activity: 0x700, contract: 0x800, tutorial: 0x900,
  greeting: 0x1000, askWay: 0x1001, askPrice: 0x1002, way: 0x1003, price: 0x1004, guardLine: 0x1005, farewell: 0x1006,
  passerBy: 0x1010, bark: 0x1011, innOrder: 0x1012, innReply: 0x1013, unnamed: 0x1014, unnamedReply: 0x1015,
};

/** A topic with its only line, and the group that holds it. */
const topicOf = (lineId: number) => lineId + 0x8000;
const topic = (lineId: number, fields: number[], prefix = 0) => [
  ...record("DIAL", prefix | topicOf(lineId), sub("EDID", zstr("Topic"))),
  ...group(u32(prefix | topicOf(lineId)), 7, record("INFO", prefix | lineId, fields)),
];
const questGroup = (formId: number, fields: number[], children: number[]) => [...record("QUST", formId, fields), ...group(u32(formId), 10, children)];
const alias = (id: number, name: string, fields: number[]) => [...sub("ALST", u32(id)), ...sub("ALID", zstr(name)), ...fields, ...sub("ALED", [])];
const said = (role: number, phase: number, topics: [field: string, lineId: number][], prefix = 0) => [
  ...sub("ANAM", u16(0)), ...sub("ALID", u32(role)), ...sub("SNAM", u32(phase)), ...topics.flatMap(([field, id]) => sub(field, u32(prefix | topicOf(id)))),
];

/** `edit` changes the texts, as an update of the game would; "" takes one away. */
export function starfieldEsm(edit = (s: string) => s): { esm: Uint8Array; archive: Uint8Array } {
  const { tables, add } = textTables();
  const named = (type: string, id: number, editorId: string, name: number[], fields: number[] = []) =>
    record(type, id, [...sub("EDID", zstr(editorId)), ...sub("FULL", name), ...fields]);
  const unique = sub("ACBS", u32(0x20));
  const spoken = (id: number, en: string, fr?: string, fields: number[] = []) => topic(id, [...fields, ...sub("NAM1", add(en, fr))]);
  const entry = (stage: number, texts: number[][], fields: number[] = []) => [
    ...sub("INDX", u16(stage)), ...texts.flatMap((t) => [...sub("QSDT", [0]), ...fields, ...sub("CNAM", t)]),
  ];
  const objective = (index: number, en: string, fr?: string) => [...sub("QOBJ", u16(index)), ...sub("NNAM", add(en, fr))];

  const relay = questGroup(
    F.relay,
    [
      ...sub("EDID", zstr("MQ01")), ...sub("FULL", add("The Lost Relay", "Le Relais perdu")), ...sub("QTYP", u32(0x475fa)),
      ...entry(10, [add("I must find <Alias=Target>.", "Je dois trouver <Alias=Target>.")]),
      ...entry(15, [add("I must find <Alias=Target>.", "Je dois trouver <Alias=Target>.")]),
      ...entry(20, [add("Ulf lied to me.")], sub("CTDA", [0])),
      ...entry(30, [add("One way."), add("Or another.")]),
      ...entry(40, [add("The relay is <b>mine</b>.", "Le relais est à moi.")]),
      ...objective(10, "Find <Alias=Target> (<Global=Found>/<Global=Total>)", "Trouver <Alias=Target> (<Global=Found>/<Global=Total>)"),
      ...objective(20, "Report to <Alias.ShortName=Boss>"),
      ...alias(1, "Ulf", sub("ALUA", u32(F.ulf))), ...alias(2, "Target", []), ...alias(3, "Guard", sub("ALUA", u32(F.guard))), ...alias(4, "Boss", sub("ALFR", u32(0x9999))),
    ],
    [
      ...record("SCEN", F.relayScene, [
        ...sub("EDID", zstr("MQ01_010_Talk")), ...sub("DATA", u32(1)),
        ...said(1, 0, [["DATA", F.greeting]]),
        ...said(1, 1, [["ESCE", F.askWay], ["ESCE", F.askPrice], ["ESCS", F.way], ["ESCS", F.price]]),
        ...said(3, 2, [["DATA", F.guardLine]]),
      ]),
      ...record("SCEN", F.relayLater, [
        ...sub("EDID", zstr("MQ01_010B_Farewell")),
        ...said(-4, 0, [["DATA", F.farewell]]),
        ...said(4, 1, [["ESCE", F.unnamed], ["ESCS", F.unnamedReply]]),
      ]),
      ...spoken(F.greeting, "You made it.", "Te voilà."),
      ...spoken(F.askWay, "Which way?", "Par où ?"),
      ...spoken(F.askPrice, "What do I earn?", "Combien ?"),
      ...spoken(F.way, "North.", "Au nord."),
      ...spoken(F.price, "Enough."),
      ...spoken(F.guardLine, "Move along."),
      ...topic(F.farewell, [...sub("ANAM", u32(F.sigrid)), ...sub("DNAM", u32(F.bark))]),
      ...spoken(F.unnamed, "Who are you?"),
      ...spoken(F.unnamedReply, "Your boss."),
    ],
  );
  const crowd = questGroup(
    F.crowd,
    [...sub("EDID", zstr("DialogueCrowd")), ...sub("FULL", add("Crowd Dialogue")), ...alias(1, "Actor1", sub("ALUA", u32(F.guard))), ...alias(2, "Owner", sub("ALUA", u32(F.sigrid)))],
    [
      ...record("SCEN", F.crowdScene, [...sub("EDID", zstr("Crowd_01")), ...said(1, 0, [["DATA", F.passerBy]])]),
      ...record("SCEN", F.inn, [...sub("EDID", zstr("Inn")), ...said(2, 0, [["ESCE", F.innOrder], ["ESCS", F.innReply]])]),
      ...spoken(F.passerBy, "Nice weather."),
      ...spoken(F.innOrder, "A coffee."),
      ...spoken(F.innReply, "Here."),
      ...spoken(F.bark, "Safe travels.", "Bon voyage."),
    ],
  );
  const simple = (id: number, editorId: string, name: string, type: number, ...objectives: number[][]) =>
    record("QUST", id, [
      ...sub("EDID", zstr(editorId)), ...sub("FULL", add(name)), ...sub("QTYP", u32(type)), ...objectives.flat(),
      ...alias(1, "Target", []), ...alias(2, "Place", []),
    ]);
  const esm = [
    ...record("TES4", 0, sub("HEDR", Array(12).fill(0)), 0x81),
    ...top("GMST", record("GMST", 1, sub("EDID", zstr("unread")))),
    ...top("LCTN", [
      ...named("LCTN", F.station, "Station", add("Fjell Station", "Station Fjell")), ...named("LCTN", F.stationHall, "Hall", add("Fjell Station", "Salle Fjell")),
      ...named("LCTN", F.ship, "ShipInterior", add("Ship", "Vaisseau")), ...named("LCTN", F.orbit, "Orbit", add("Fjell Orbit")),
    ]),
    ...top("NPC_", [
      ...named("NPC_", F.ulf, "Ulf", add("Ulf"), unique), ...named("NPC_", F.guard, "Guard", add("Guard", "Garde"), sub("ACBS", u32(0))),
      ...compressed("NPC_", F.sigrid, [...sub("EDID", zstr("Sigrid")), ...sub("FULL", add("Sigrid")), ...unique]),
    ]),
    ...top("PERK", [
      ...named("PERK", F.piloting, "Skill_Piloting", add("Piloting", "Pilotage")), ...named("PERK", F.empath, "TRAIT_Empath", add("Empath")),
      ...named("PERK", F.soldier, "BackgroundSoldier", add("Soldier")), ...named("PERK", F.magazine, "MagPerk_Issue1", add("Issue 1")),
    ]),
    ...top("QUST", [
      ...relay, ...crowd,
      ...simple(F.activity, "FFStation", "Pointer to the bar", 0x475f8, objective(10, "Talk to the barkeeper", "Parler au barman"), objective(20, "Visit the mine")),
      ...simple(F.contract, "MB_Bounty", "Kill <Alias=Target> on <Alias=Place>", 0x1e2d30, objective(10, "Kill <Alias=Target>")),
      ...simple(F.tutorial, "MQ_TutorialMisc", "Tutorial pointer", 0x475f8, objective(10, "Press A")),
    ]),
  ];
  const files: Record<string, number[]> = {};
  for (const language of ["en", "fr"]) {
    for (const kind of ["strings", "dlstrings", "ilstrings"]) files[`Strings\\Starfield_${language}.${kind}`] = stringTable(tables[language].map(([id, s]) => [id, edit(s)]), kind !== "strings");
  }
  return { esm: Uint8Array.from(esm), archive: ba2(files) };
}

/** A medium plugin of another author, its texts in the plugin itself: a line in a scene of its own. */
export function mediumEsm(): Uint8Array {
  const own = 0xfd000000;
  return Uint8Array.from([
    ...record("TES4", 0, [...sub("HEDR", Array(12).fill(0)), ...sub("MAST", zstr("Starfield.esm"))], 0x401),
    ...top("QUST", questGroup(
      own | 0x10,
      [...sub("EDID", zstr("FJ01")), ...sub("FULL", zstr("Beyond the Fjord")), ...sub("QOBJ", u16(10)), ...sub("NNAM", zstr("Cross the fjord")), ...alias(1, "Ulf", sub("ALUA", u32(F.ulf)))],
      [
        ...record("SCEN", own | 0x20, [...sub("EDID", zstr("FJ01_Start")), ...said(1, 0, [["DATA", 0x30]], own)]),
        ...topic(0x30, sub("NAM1", zstr("Come with me.")), own),
      ],
    )),
  ]);
}

export function gameFiles(edit?: (s: string) => string): Record<string, Uint8Array> {
  const { esm, archive } = starfieldEsm(edit);
  return {
    [`${GAME}\\Starfield.exe`]: new Uint8Array(1),
    [`${DATA}\\Starfield.esm`]: esm,
    [`${DATA}\\Starfield - Localization.ba2`]: archive,
    [`${DATA}\\Fjell.esm`]: mediumEsm(),
  };
}
