/** Builders for Baldur's Gate 3 files. Fictional quests, characters and lines only. */
import * as zlib from "node:zlib";
import { lz4Literals, text, u16, u32 } from "./skyrimFixtures";

export const PROFILES = "H:\\AppData\\Local\\Larian Studios\\Baldur's Gate 3\\PlayerProfiles";
export const STORY = `${PROFILES}\\Public\\Savegames\\Story`;
export const GAME = "G:\\Bg3";
export const BACKUPS = "A:\\backups\\baldurs-gate-3";
export const CAMPAIGN = "0a1b2c3d-0000-4000-8000-00000000000a";
export const T0 = 1_700_000_000;

const pad = (bytes: number[], length: number) => [...bytes, ...new Array<number>(length - bytes.length).fill(0)];
const plain = (bytes: Uint8Array | number[]) => [...bytes];

/** An LZ4 frame of one block, stored as it is. */
const lz4FrameOf = (bytes: number[]) => [
  ...u32(0x184d2204), 0x40, 0x40, 0, ...u32((0x80000000 | bytes.length) >>> 0), ...bytes, ...u32(0),
];

/** By their number in the packages. */
const PACKERS: ((bytes: Uint8Array) => number[])[] = [
  plain,
  (bytes) => plain(zlib.deflateSync(bytes)),
  (bytes) => lz4Literals(plain(bytes)),
  (bytes) => plain(zlib.zstdCompressSync(bytes)),
];

export interface PackageOptions {
  method?: number;
  priority?: number;
  version?: number;
  flags?: number;
  /** Files kept in the next file of the package. */
  inNextPart?: string[];
}

/** A package (`.pak`, `.lsv`). */
export const pak = (files: Record<string, Uint8Array | string>, options: PackageOptions = {}): Uint8Array => pakParts(files, options)[0];

/** The two files of a package in two parts. */
export function pakParts(
  files: Record<string, Uint8Array | string>,
  { method = 1, priority = 0, version = 18, flags = 0, inNextPart = [] }: PackageOptions = {},
): [Uint8Array, Uint8Array] {
  const body: number[] = [];
  const nextPart: number[] = [];
  const list: number[] = [];
  for (const [name, content] of Object.entries(files)) {
    const bytes = typeof content === "string" ? Uint8Array.from(text(content)) : content;
    const packed = (PACKERS[method] ?? plain)(bytes);
    const part = inNextPart.includes(name) ? 1 : 0;
    const offset = part === 1 ? nextPart.length : 40 + body.length;
    list.push(...pad(text(name), 256), ...u32(offset), ...u16(0), part, method, ...u32(packed.length), ...u32(method === 0 ? 0 : bytes.length));
    for (const byte of packed) (part === 1 ? nextPart : body).push(byte);
  }
  const packedList = lz4Literals(list);
  const listBytes = [...u32(Object.keys(files).length), ...u32(packedList.length), ...packedList];
  // The sum stands for the content, as in the game's files.
  const sum = body.reduce((a, b) => (Math.imul(a, 31) + b) >>> 0, 7);
  const header = [
    ...text("LSPK"), ...u32(version), ...u32(40 + body.length), ...u32(0), ...u32(listBytes.length), flags, priority,
    ...pad(u32(sum), 16), ...u16(inNextPart.length > 0 ? 2 : 1),
  ];
  return [Uint8Array.from([...header, ...body, ...listBytes]), Uint8Array.from(nextPart)];
}

/** An attribute: its type, then its bytes. */
export type Attribute = [type: number, bytes: number[]];
export const num = (value: number): Attribute => [5, u32(value)];
export const long = (value: number): Attribute => [32, [...u32(value), ...u32(0)]];
export const bool = (value: boolean): Attribute => [19, [value ? 1 : 0]];
export const str = (value: string): Attribute => [22, [...text(value), 0]];
export const tr = (id: string): Attribute => [28, [...u16(1), ...u32(id.length + 1), ...text(id), 0]];
export const uuid = (value: string): Attribute => {
  const hex = value.replace(/-/g, "").match(/../g)!.map((b) => parseInt(b, 16));
  return [31, [3, 2, 1, 0, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12, 15, 14].map((i) => hex[i])];
};

export interface LsfTree {
  name: string;
  attributes?: Record<string, Attribute>;
  children?: LsfTree[];
}
export const node = (name: string, attributes: Record<string, Attribute> = {}, children: LsfTree[] = []): LsfTree => ({ name, attributes, children });

export interface LsfOptions {
  version?: number;
  /** 1: nodes and attributes say where the next one is. */
  layout?: number;
  method?: number;
  /** Bytes of the section of keys, which is not read. */
  keys?: number[];
}

/** A binary resource (`.lsf`). */
export function lsf(roots: LsfTree[], { version = 6, layout = 1, method = 2, keys = [] }: LsfOptions = {}): Uint8Array {
  const names: string[] = [];
  // One list per name.
  const idOf = (name: string) => (names.includes(name) ? names.indexOf(name) : names.push(name) - 1) * 0x10000;
  const nodes: { name: number; parent: number; first: number; next: number }[] = [];
  const attributes: { name: number; type: number; node: number; isLast: boolean; offset: number }[] = [];
  const values: number[] = [];
  const add = (tree: LsfTree, parent: number): number => {
    const index = nodes.length;
    const own = Object.entries(tree.attributes ?? {});
    nodes.push({ name: idOf(tree.name), parent, first: own.length > 0 ? attributes.length : -1, next: -1 });
    own.forEach(([name, [type, bytes]], i) => {
      attributes.push({ name: idOf(name), type: type | (bytes.length << 6), node: index, isLast: i === own.length - 1, offset: values.length });
      values.push(...bytes);
    });
    addAll(tree.children ?? [], index);
    return index;
  };
  const addAll = (trees: LsfTree[], parent: number) => {
    const added = trees.map((tree) => add(tree, parent));
    added.forEach((index, i) => (nodes[index].next = added[i + 1] ?? -1));
  };
  addAll(roots, -1);
  const i32 = (n: number) => u32(n >>> 0);
  // Without links, a number that says which attributes go together, and not which node has them.
  const groupOf = (owner: number) => nodes.length - 2 - owner;
  const nodeBytes = nodes.flatMap(({ name, parent, first, next }) =>
    layout === 1 ? [...u32(name), ...i32(parent), ...i32(next), ...i32(first)] : [...u32(name), ...i32(first), ...i32(parent)],
  );
  const attributeBytes = attributes.flatMap(({ name, type, node: owner, isLast, offset }, i) =>
    layout === 1 ? [...u32(name), ...u32(type), ...i32(isLast ? -1 : i + 1), ...u32(offset)] : [...u32(name), ...u32(type), ...i32(groupOf(owner))],
  );
  const nameBytes = [...u32(names.length), ...names.flatMap((name) => [...u16(1), ...u16(text(name).length), ...text(name)])];
  // The keys are listed second and stored last.
  const sections = [nameBytes, nodeBytes, attributeBytes, values, ...(version >= 6 ? [keys] : [])];
  const packed = sections.map((bytes, i) => {
    if (method === 0 || bytes.length === 0) return bytes;
    if (method === 3) return PACKERS[3](Uint8Array.from(bytes));
    return i === 0 ? lz4Literals(bytes) : lz4FrameOf(bytes);
  });
  const sizes = sections.map((bytes, i) => [...u32(bytes.length), ...u32(method === 0 ? 0 : packed[i].length)]);
  if (version >= 6) sizes.splice(1, 0, ...sizes.splice(4, 1));
  return Uint8Array.from([
    ...text("LSOF"), ...u32(version), ...u32(0), ...u32(0),
    ...sizes.flat(),
    method, 0, 0, 0, ...u32(layout),
    ...packed.flat(),
  ]);
}

/** A table of texts (`.loca`). */
export function loca(texts: Record<string, string>): Uint8Array {
  const entries = Object.entries(texts).map(([id, value]) => ({ id, bytes: [...text(value), 0] }));
  return Uint8Array.from([
    ...text("LOCA"), ...u32(entries.length), ...u32(12 + entries.length * 70),
    ...entries.flatMap(({ id, bytes }) => [...pad(text(id), 64), ...u16(1), ...u32(bytes.length)]),
    ...entries.flatMap(({ bytes }) => bytes),
  ]);
}

export interface LineFixture {
  text: string;
  /** Text id of who speaks; the player without it. */
  by?: string;
  isPlayer?: boolean;
  isNarrator?: boolean;
  template?: string;
  /** 0: male, 1: female. */
  speaker?: number;
  listener?: number;
  roll?: { isSuccess: boolean; isPassive?: boolean; ability?: number; skill?: number };
}

export interface TalkFixture {
  file: string;
  /** On the game's clock. */
  at: number;
  day?: number;
  region?: string;
  lines: LineFixture[];
}

export interface QuestFixture {
  steps: string[];
  objective?: string;
  isClosed?: boolean;
  isLocked?: boolean;
}

export interface SaveFixture {
  campaign?: string;
  hero?: string;
  /** Seconds since 1970. */
  time: number;
  /** Minutes played. */
  minutes: number;
  /** Seconds on the game's clock; the same as the time played without it. */
  clock?: number;
  place?: string;
  party?: { Origin: string; Level: number; Classes?: { Main: string; Sub?: string }[] }[];
  difficulty?: string[];
  talks?: TalkFixture[];
  quests?: Record<string, QuestFixture>;
  flags?: string[];
}

const HERO = { Origin: "Generic", Level: 3, Classes: [{ Main: "Bard", Sub: "LoreCollege" }] };

const lineNode = ({ text: id, by, isPlayer = by === undefined, isNarrator = false, template, speaker = 0, listener = 0, roll }: LineFixture) =>
  node("DialogLogLine", {
    DLogLine_Text: tr(roll ? "ls::TranslatedStringRepository::s_HandleUnknown" : id),
    ...(by ? { DLogLine_SpeakerName: tr(by) } : {}),
    ...(template ? { CustomIconImg: str(template) } : {}),
    DLogLine_SpeakerNameColour: num(isPlayer ? 43 : 7),
    DLogLine_SpeakerIndex: [4, u32(isNarrator || roll ? 0xffffffff : 0)],
    DLogLine_SpeakerIdentity: num(speaker),
    DLogLine_AddressedSpeakerIdentity: num(listener),
    ...(roll
      ? { RollIsSuccess: bool(roll.isSuccess), RollIsPassive: bool(roll.isPassive ?? false), RollAbility: num(roll.ability ?? 0), RollSkill: num(roll.skill ?? 255) }
      : {}),
  });

export const globals = ({ minutes, clock = minutes * 60, talks = [], quests = {}, flags = [] }: SaveFixture): LsfTree[] => [
  node("GameControl", { TotalDurationTimer: num(minutes) }),
  node("Journal", { CurrentGameTime: num(clock) }, [
    node("DialogLogs", {}, talks.map(({ file, at, day = 0, region, lines }) =>
      node("DialogLog", { DLOG_FileName: str(`${file}.lsj`), DLOG_Timestamp: num(at), DLOG_GameDay: num(day), ...(region ? { DLOG_LevelName: tr(region) } : {}) }, [
        node("DialogLogLines", {}, lines.map(lineNode)),
      ]),
    )),
    node("Quests", {}, [
      node("Quests", {}, Object.entries(quests).map(([id, { steps, objective = "", isClosed = false, isLocked = false }]) =>
        node("QuestsProgress", { MapKey: str(id) }, [
          node("MapValue", {}, [
            node("Quest", { QuestUnlocked: bool(!isLocked), QuestDisabled: bool(isClosed), ObjectiveID: str(objective) },
              steps.map((step) => node("QuestUnlockedSteps", { QuestUnlockedSteps: str(step) }))),
          ]),
        ]),
      )),
    ]),
  ]),
  node("OsirisVariableHelper", {}, [
    node("VariableManager", {}, [
      node("FlagMap", {}, [
        node("FlagContainerMap", {}, [...flags.map((flag) => ({ flag, isOn: true })), { flag: "ffffffff-0000-4000-8000-000000000000", isOn: false }].map(({ flag, isOn }) =>
          node("Object", { MapKey: uuid(flag) }, [node("FlagContainerMap", { Flags: bool(isOn) })]),
        )),
      ]),
    ]),
  ]),
];

export const meta = ({ campaign = CAMPAIGN, hero = "Brynja", time, place = "MILL_Yard" }: SaveFixture): LsfTree[] => [
  node("MetaData", {}, [
    node("MetaData", { GameSessionID: str(campaign), LeaderName: str(hero), SaveTime: long(time), CurrentSubRegion: str(place) }),
  ]),
];

export const partyJson = ({ party = [HERO], difficulty = ["DifficultyMedium"] }: SaveFixture) =>
  JSON.stringify({ "Active Party": { Characters: party }, Difficulty: difficulty });

export const save = (fixture: SaveFixture): Uint8Array =>
  pak({ "meta.lsf": lsf(meta(fixture)), "SaveInfo.json": partyJson(fixture), "Globals.lsf": lsf(globals(fixture)) });

/** As the versions of the game since Patch 8 are said to write it. */
export const recentSave = (fixture: SaveFixture): Uint8Array =>
  pak(
    {
      "meta.lsf": lsf(meta(fixture), { version: 7, method: 3 }),
      "Info.json": partyJson(fixture),
      "Globals.lsf": lsf(globals(fixture), { version: 7, method: 3 }),
    },
    { method: 3 },
  );

export const savePath = (name: string, story = STORY) => `${story}\\Brynja-1__${name}\\${name}.lsv`;
export const saveId = (name: string, { time, minutes }: SaveFixture) => `${name}_${time}_${minutes * 60}`;

export const SMITH = "0000aaaa-0000-4000-8000-000000000001";
export const LAEZEL = "0000aaaa-0000-4000-8000-000000000002";
/** The switches the module knows. */
export const LAEZEL_IN_TEAM = "57d93a1d-4400-4307-845f-25d9a250d332";
export const RAGZLIN_DEFEATED = "d985480d-6158-0b0f-adfc-4bf3db785bf1";
const RAGZLIN = "h1cf6d66egc87bg4e0dg8b0bgc21e9d18759a";

export const ENGLISH: Record<string, string> = {
  n_ulf: "Ulf", n_brynja: "Brynja", n_laezel: "Lae'zel", n_narrator: "Narrator", [RAGZLIN]: "The Bell Eater",
  t_lost: "The bell is gone. <i>Nobody</i> saw it.", t_find: "I will find it, or my name is not [GEN_PlayerName_01].",
  t_look: "<i>Look under the bell tower.</i>", t_thanks: "You are tired, friend.", t_shout: "Fresh bread!", t_bridge: "The bridge falls.",
  t_think: "Something moves in the dark.",
  q_bell: "The Lost Bell", q_bell2: "The Found Bell", q_count: "Counter", q_laezel: "Another Hero", q_mill: "The Mill",
  s_ask: "Ulf lost his bell.", s_seen: "We saw the bell.", s_done: "We gave the bell back.", s_empty: "%%% EMPTY", s_mill: "The mill is haunted.",
  o_find: "Find the bell.", p_yard: "Old Mill", p_tower: "Bell Tower", r_valley: "The Valley",
  c_bard: "Bard", c_lore: "College of Lore", d_medium: "Balanced", d_honour: "Honour",
};
export const FRENCH: Record<string, string> = {
  ...ENGLISH,
  t_lost: "La cloche a disparu.", t_thanks: "Tu es fatigué, l'ami.", q_bell: "La cloche perdue", o_find: "Trouver la cloche.",
  p_yard: "Vieux Moulin", r_valley: "La vallée",
};
/** Written only in the version said to a woman. */
const FRENCH_TO_WOMEN = { t_thanks: "Tu es fatiguée, l'amie." };

const attribute = (id: string, value: string) => `<attribute id="${id}" type="FixedString" value="${value}" />`;
const translated = (id: string, handle: string) => `<attribute id="${id}" type="TranslatedString" handle="${handle}" version="1" />`;
const lsx = (nodes: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<save><region id="Root"><node id="root"><children>${nodes}</children></node></region></save>`;
const xmlNode = (id: string, attributes: string, children = "") =>
  `<node id="${id}">${attributes}${children && `<children>${children}</children>`}</node>`;
const step = (id: string, textId: string, title = "ls::TranslatedStringRepository::s_HandleUnknown") =>
  xmlNode("QuestStep", attribute("ID", id) + translated("Description", textId) + translated("QuestTitleOverride", title));
const quest = (id: string, title: string, steps: string, isVisible = true) =>
  xmlNode("Quest", attribute("QuestID", id) + translated("QuestTitle", title) + attribute("QuestVisiblity", isVisible ? "True" : "False"), steps);

/** A character the player makes has no template. */
const origin = (name: string, template: string | null, title: string) =>
  xmlNode("Origin", attribute("Name", name) + (template === null ? "" : attribute("GlobalTemplate", template)) + translated("DisplayName", title));

export const QUESTS = lsx(
  quest("MILL_Bell", "q_bell", step("Ask", "s_ask") + step("Seen", "s_seen") + step("Hidden", "s_empty") + step("Done", "s_done", "q_bell2")) +
    quest("HIDDEN_Count", "q_count", step("One", "s_ask"), false) +
    quest("ORI_Avatar_Laezel", "q_laezel", step("One", "s_ask")) +
    quest("MILL_Ghost", "q_mill", step("One", "s_mill")),
);

const conversation = (name: string, priority: number) => node("resource", { Name: str(name), TimelineSplitScreenPriority: num(priority) });

export const GUSTAV: Record<string, Uint8Array | string> = {
  "Mods/Gustav/Story/Journal/quest_prototypes.lsx": QUESTS,
  "Mods/Gustav/Story/Journal/objective_prototypes.lsx": lsx(xmlNode("Objective", attribute("ObjectiveID", "FindBell") + translated("Description", "o_find"))),
  "Mods/Gustav/Localization/places.lsf": lsf([node("TranslatedStringKeys", {}, [
    node("TranslatedStringKey", { UUID: str("MILL_Yard"), Content: tr("p_yard") }),
    node("TranslatedStringKey", { UUID: str("MILL_Tower"), Content: tr("p_tower") }),
  ])]),
  "Public/Gustav/Content/Assets/Dialogs/[PAK]_Dialogs/_merged.lsf": lsf(
    [node("DialogBank", {}, [conversation("MILL_BridgeFalls", 2), conversation("MILL_Baker", 0)])],
    { version: 7, method: 3 },
  ),
};
export const SHARED: Record<string, Uint8Array | string> = {
  "Public/Shared/Origins/Origins.lsx": lsx(origin("Laezel", LAEZEL, "n_laezel") + origin("Generic", null, "n_brynja")),
  "Public/Shared/ClassDescriptions/ClassDescriptions.lsx": lsx(
    xmlNode("ClassDescription", attribute("Name", "Bard") + translated("DisplayName", "c_bard")) +
      xmlNode("ClassDescription", attribute("Name", "LoreCollege") + translated("DisplayName", "c_lore")),
  ),
  "Public/Shared/Ruleset/Rulesets.lsx": lsx(
    xmlNode("Ruleset", attribute("Name", "DIFFICULTY_MEDIUM") + translated("DisplayName", "d_medium")) +
      xmlNode("Ruleset", attribute("Name", "RULESET_HONOUR") + translated("DisplayName", "d_honour")),
  ),
};

export const gameFiles = (): Record<string, Uint8Array> => ({
  [`${GAME}\\Data\\Gustav.pak`]: pak(GUSTAV, { method: 2 }),
  [`${GAME}\\Data\\GustavX.pak`]: pak({ "readme.txt": "" }, { method: 3, priority: 10 }),
  [`${GAME}\\Data\\Shared.pak`]: pak(SHARED),
  [`${GAME}\\Data\\Localization\\English.pak`]: pak({ "Localization/English/english.loca": loca(ENGLISH) }, { method: 2 }),
  [`${GAME}\\Data\\Localization\\French\\French.pak`]: pak({
    "Localization/French/french.loca": loca(FRENCH),
    "Localization/French/french_to_F.loca": loca(FRENCH_TO_WOMEN),
  }),
});
