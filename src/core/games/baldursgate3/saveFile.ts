/** What the module reads of a save (`.lsv`). See docs/baldurs-gate-3.md#saves. */
import type { Io } from "../../io";
import type { Logged, SaveLog } from "./history";
import { parseLsf, type LsfNode } from "./lsf";
import { LarianPackage, readHeader } from "./package";
import type { Identity } from "./texts";

/** The party, as JSON; versions of the game name the file differently. */
const PARTY_FILES = ["SaveInfo.json", "Info.json"];
/** Color of the name of the character the player controls, in the log of conversations. */
const CONTROLLED_COLOR = 43;
/** A line of the narrator, and the result of a die, belong to no character. */
const NO_SPEAKER = -1;
/** Text id of a line that shows the result of a die. */
const ROLL_TEXT = /s_HandleUnknown$/;
const IDENTITIES: Identity[] = ["M", "F", "X"];
const MINUTE_SEC = 60;
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

export interface PartyMember {
  /** "Laezel", or "Generic" for a character the player made, "DarkUrge" for the Dark Urge. */
  origin: string;
  level: number;
  classes: { main: string; sub?: string }[];
}

/** What a reading comes from: the start of the package, which changes with what it holds. */
interface ReadFrom {
  header: string;
}

/** What describes a save, quickly read. */
export interface SaveSummary extends ReadFrom {
  /** Same for every save of a playthrough, as `campaignIdOf` gives it. */
  campaignId: string;
  hero: string;
  realTimeMs: number;
  /** Key of the place where the player stands. */
  place?: string;
  party: PartyMember[];
  difficulty: string[];
}

export interface Roll {
  isSuccess: boolean;
  /** The game rolled by itself, without asking. */
  isPassive: boolean;
  ability: number;
  skill: number;
}

export interface LoggedLine {
  textId: string;
  /** Text id of the name; one made up while playing for the members of the party. */
  nameId: string;
  /** Template of the character who speaks; empty for the narrator. */
  template: string;
  isPlayer: boolean;
  isNarrator: boolean;
  speaker: Identity;
  listener: Identity;
  /** The line only tells the result of a die. */
  roll?: Roll;
}

export interface LoggedDialogue extends Logged {
  /** Name of the conversation in the game's files. */
  name: string;
  /** Day of the adventure, from 0. */
  day: number;
  /** Text id of the region. */
  regionId: string;
  lines: LoggedLine[];
}

export interface SavedQuest {
  id: string;
  /** Shown in the journal. */
  isUnlocked: boolean;
  isClosed: boolean;
  objective: string;
  /** Entries received, in order. */
  steps: string[];
}

/** What a save tells of the story. */
export interface SaveStory extends SaveLog<LoggedDialogue>, ReadFrom {
  quests: SavedQuest[];
  flags: Set<string>;
}

/** The file could not be read, which says nothing of what it holds: the next try may work. */
export class SaveNotReadError extends Error {}

function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`Not found in the save: ${what}`);
  return value;
}

const rootOf = (roots: LsfNode[], name: string) => required(roots.find((r) => r.name === name), name);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/**
 * Runs `read` on an open save. The game may erase or replace the file at any moment, while it is
 * opened too: what was understood of it, or not, only counts if it is still the same at the end.
 */
async function withSave<T>(io: Io, path: string, read: (save: LarianPackage) => Promise<T>): Promise<T & ReadFrom> {
  // Only a file that cannot be read may be read later; one that is understood wrongly stays so.
  const guarded: Pick<Io, "readBytes"> = {
    readBytes: (...args) =>
      io.readBytes(...args).catch((error: unknown) => {
        throw new SaveNotReadError(error instanceof Error ? error.message : String(error));
      }),
  };
  const header = String(await readHeader(guarded, path));
  try {
    return { ...(await read(await LarianPackage.open(guarded, path))), header };
  } finally {
    const after = String(await readHeader(guarded, path));
    // Takes the place of the result, or of the error.
    if (after !== header) throw new SaveNotReadError("Save replaced meanwhile");
  }
}

/**
 * The only form of a campaign's id, found in a save or as the name of the folder of its copies: a
 * UUID in lower case. Undefined for anything else, which must not name a folder.
 */
export function campaignIdOf(text: string | undefined): string | undefined {
  const id = text?.toLowerCase();
  return id && UUID.test(id) ? id : undefined;
}

/** A number that goes in the names of the copies, which are read back. */
function wholeNumber(node: LsfNode, name: string): number {
  const value = required(node.number(name), name);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Not understood in the save: ${name}`);
  return value;
}

export function readSummary(io: Io, path: string): Promise<SaveSummary> {
  return withSave(io, path, async (save) => {
    const meta = required(rootOf(parseLsf(await save.read("meta.lsf")), "MetaData").child("MetaData"), "MetaData");
    const partyFile = required(PARTY_FILES.find((name) => save.has(name)), PARTY_FILES[0]);
    return {
      campaignId: required(campaignIdOf(meta.text("GameSessionID")), "GameSessionID"),
      hero: required(meta.text("LeaderName"), "LeaderName"),
      realTimeMs: wholeNumber(meta, "SaveTime") * 1000,
      place: meta.text("CurrentSubRegion") || undefined,
      ...parseParty(JSON.parse(await save.readText(partyFile))),
    };
  });
}

function parseParty(json: unknown): Pick<SaveSummary, "party" | "difficulty"> {
  const active = isRecord(json) ? json["Active Party"] : undefined;
  const characters = isRecord(active) ? active.Characters : undefined;
  if (!isRecord(json) || !Array.isArray(characters)) throw new Error("Party of the save not understood");
  return {
    party: characters.map(parseMember),
    difficulty: Array.isArray(json.Difficulty) ? json.Difficulty.map(String) : [],
  };
}

function parseMember(character: unknown): PartyMember {
  // Creatures summoned and guests of the party have no class.
  const { Level: level, Classes: saved = [], Origin: origin } = isRecord(character) ? character : {};
  if (typeof level !== "number" || typeof origin !== "string" || !Array.isArray(saved)) {
    throw new Error("Party of the save not understood");
  }
  const classes = saved.filter(isRecord).map(({ Main, Sub }) => ({
    main: String(Main),
    ...(typeof Sub === "string" && Sub ? { sub: Sub } : {}),
  }));
  return { origin, level, classes };
}

export function readStory(io: Io, path: string): Promise<SaveStory> {
  return withSave(io, path, async (save) => parseGlobals(parseLsf(await save.read("Globals.lsf"))));
}

function parseGlobals(roots: LsfNode[]): Omit<SaveStory, keyof ReadFrom> {
  const journal = rootOf(roots, "Journal");
  const played = wholeNumber(rootOf(roots, "GameControl"), "TotalDurationTimer");
  return {
    playtimeSec: played * MINUTE_SEC,
    clockSec: required(journal.number("CurrentGameTime"), "CurrentGameTime"),
    log: required(journal.child("DialogLogs"), "DialogLogs").children("DialogLog").map(parseDialogue),
    quests: required(journal.child("Quests")?.child("Quests"), "Quests").children("QuestsProgress").map(parseQuest),
    flags: parseFlags(rootOf(roots, "OsirisVariableHelper")),
  };
}

function parseDialogue(node: LsfNode): LoggedDialogue {
  const file = required(node.text("DLOG_FileName"), "DLOG_FileName");
  const clockSec = required(node.number("DLOG_Timestamp"), "DLOG_Timestamp");
  return {
    key: `${file}:${clockSec}:${node.number("DLOG_DialogID") ?? 0}`,
    name: file.replace(/\.lsj$/, ""),
    clockSec,
    day: node.number("DLOG_GameDay") ?? 0,
    regionId: node.handle("DLOG_LevelName") ?? "",
    lines: node.child("DialogLogLines")?.children("DialogLogLine").map(parseLine) ?? [],
  };
}

function parseLine(node: LsfNode): LoggedLine {
  const textId = required(node.handle("DLogLine_Text"), "DLogLine_Text");
  const identity = (name: string) => IDENTITIES[node.number(name) ?? 0] ?? "X";
  return {
    textId,
    nameId: node.handle("DLogLine_SpeakerName") ?? "",
    template: node.text("CustomIconImg") ?? "",
    isPlayer: required(node.number("DLogLine_SpeakerNameColour"), "DLogLine_SpeakerNameColour") === CONTROLLED_COLOR,
    isNarrator: node.number("DLogLine_SpeakerIndex") === NO_SPEAKER,
    speaker: identity("DLogLine_SpeakerIdentity"),
    listener: identity("DLogLine_AddressedSpeakerIdentity"),
    ...(ROLL_TEXT.test(textId) ? { roll: parseRoll(node) } : {}),
  };
}

const parseRoll = (node: LsfNode): Roll => ({
  isSuccess: required(node.flag("RollIsSuccess"), "RollIsSuccess"),
  isPassive: required(node.flag("RollIsPassive"), "RollIsPassive"),
  ability: required(node.number("RollAbility"), "RollAbility"),
  skill: required(node.number("RollSkill"), "RollSkill"),
});

function parseQuest(node: LsfNode): SavedQuest {
  const quest = required(node.child("MapValue")?.child("Quest"), "Quest");
  return {
    id: required(node.text("MapKey"), "MapKey"),
    isUnlocked: required(quest.flag("QuestUnlocked"), "QuestUnlocked"),
    isClosed: required(quest.flag("QuestDisabled"), "QuestDisabled"),
    objective: quest.text("ObjectiveID") ?? "",
    steps: quest.children("QuestUnlockedSteps").map((s) => required(s.text("QuestUnlockedSteps"), "QuestUnlockedSteps")),
  };
}

/** The switches of the story that are on. */
function parseFlags(helper: LsfNode): Set<string> {
  const map = required(helper.child("VariableManager")?.child("FlagMap")?.child("FlagContainerMap"), "FlagMap");
  const isOn = (node: LsfNode) => node.child("FlagContainerMap")?.flag("Flags") === true;
  return new Set(map.children("Object").filter(isOn).map((node) => required(node.text("MapKey"), "MapKey")));
}
