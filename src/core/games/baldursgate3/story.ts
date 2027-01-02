/**
 * What a save tells, in the game's words: conversations, journal, party and enemies. See
 * docs/baldurs-gate-3.md#episodes.
 */
import { formatTranscript } from "../../prompts";
import type { DialogueEntry, DialogueLine, ProgressItem, Quest } from "../../types";
import { difficultyKey, type GameData, type GameQuest } from "./gameData";
import { sharedLines, type History } from "./history";
import type { LoggedDialogue, LoggedLine, PartyMember, Roll, SavedQuest, SaveStory, SaveSummary } from "./saveFile";
import type { GameTexts } from "./texts";

/** Origins no companion has: a character the player made, and the Dark Urge. */
const HERO_ORIGINS = ["generic", "darkurge"];
/** Quests of an origin character played as the hero; the game fills them in for the others too. */
const HERO_QUEST = /^ORI_Avatar_([^_]+)/;
/** What the game writes for a journal entry that is never shown. */
const EMPTY_TEXT = /%%%/;
/** A name, or a number, the game fills in. */
const HERO_NAME = /\[GEN_PlayerName[^\]]*\]/g;
const PARAMETER = /\[[\w-]*_[\w-]*\]/g;
/** An answer that is an action rather than words. */
const ACTION = /^<i>([^<]*)<\/i>$/;
const TAG = /<[^>]*>/g;

/** Journal entries told of what was played before the first save known; past it, only the last ones of each quest. */
const MAX_PAST_ENTRIES = 250;

/** For somebody whose name is not found: the writing service then goes by what they say. */
const UNNAMED = "NPC";
const UNNAMED_NARRATOR = "Narrator";

/** Characters left to what is said between two answers in an episode too long, tried in this order. */
const SHORTENED_ROOMS = [600, 300, 150];
/** Then lines left to a conversation, the player's answers included. */
const SHORTENED_LINES = [20, 10, 4];
const LEFT_OUT = "[…]";

/** By their number in the log. */
const SKILLS = [
  "Deception", "Intimidation", "Performance", "Persuasion", "Acrobatics", "Sleight of Hand", "Stealth", "Arcana", "History",
  "Investigation", "Nature", "Religion", "Athletics", "Animal Handling", "Insight", "Medicine", "Perception", "Survival",
];
const ABILITIES = [undefined, "Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"];

/** Companions, with the switch the game sets while they belong to the team, in the party or at camp. */
const COMPANION_FLAGS: Record<string, string> = {
  Astarion: "24ae9cee-0516-47c6-8291-cb143256264d",
  Gale: "4f1acb3b-17e8-4036-a43c-fc6ee2828061",
  Halsin: "77382f4f-8302-4642-b6ba-6f0bc8acf5c3",
  Jaheira: "d7d29efe-70bb-47c2-9db3-bc8a10347bc6",
  Karlach: "b1e6f12a-600a-4e2e-9871-b08a9fe3a617",
  Laezel: "57d93a1d-4400-4307-845f-25d9a250d332",
  Minsc: "3510cd49-7ff6-475c-829b-d4d68a07b085",
  Minthara: "fa0e4e0b-08f9-4094-bfed-5205481c683c",
  Shadowheart: "7f9ac9e8-1e8d-4bf8-8716-68215f0f066e",
  Wyll: "24e24ca7-3446-440b-b645-19404845e108",
};

/**
 * Main enemies, with the switch the game sets once they are defeated for good and the text id
 * of their name. Those who may come back, or join the player, are not among them.
 */
const ENEMIES: { id: string; flag: string; nameId: string }[] = [
  { id: "Ragzlin", flag: "d985480d-6158-0b0f-adfc-4bf3db785bf1", nameId: "h1cf6d66egc87bg4e0dg8b0bgc21e9d18759a" },
  { id: "Gut", flag: "da96ba46-0088-4c25-9356-eba9f063bd68", nameId: "h55296737gfd39g4552g8e9egade1f9e465cb" },
  { id: "Nere", flag: "53f1e115-adf8-4608-b85c-08e0dc7d67ad", nameId: "h19c139a2g3f95g4928g95a0g9a1f535ca29e" },
  { id: "Grym", flag: "6e173bc8-a5ba-4052-a480-5222438a35d1", nameId: "h14ff3592g1eb6g47b0g9350gc7434295b9bb" },
  { id: "Balthazar", flag: "c8fc43c5-f6bb-4c15-9869-8ceefc288ef2", nameId: "he1379cb5g0146g46e1g8e8agdadb2b27f854" },
  { id: "Ketheric", flag: "668558ed-0052-0777-64f7-a8a197c40cc5", nameId: "h7fa3812ege673g4f72gb6c6g829b1b50ca76" },
  { id: "Cazador", flag: "5258c8d8-09a3-4343-bb6e-13ff5b8e3438", nameId: "h5a58f0ceg906cg456fg883ag47465a45ebe4" },
  { id: "Sarevok", flag: "e9d30711-af25-4ba9-813e-cc7c131b17b6", nameId: "hb1b85627g446eg48f6g9fc4gf6c5a3ac7ccb" },
  { id: "Orin", flag: "c716e4d9-e6ed-445c-a710-ee4d91c67298", nameId: "ha30120d8g8331g4ff2g9489g903703d1776f" },
  { id: "Raphael", flag: "92f6d5f6-86af-4339-ad8a-da9d629f0dae", nameId: "h1ea7aa50g70c6g4ce4g85b2geedd37622b36" },
  { id: "Gortash", flag: "74dd56ff-7e00-42a6-a0f3-0d122f364769", nameId: "h8170474agd8d1g45ddg8be1gcb5c06591092" },
];

export interface GameFiles {
  data: GameData;
  texts: GameTexts;
}

/** "Lae'zel" and "Laezel", "ShadowHeart" and "Shadowheart". */
const plainName = (name: string) => name.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

/**
 * Whom the player plays: the character they made or the Dark Urge, else the origin character the
 * save names as its leader, else the first of the party, where the order says little. A name the
 * game translates is not looked for: the facts of an episode must not change with the language.
 */
export const heroOf = ({ party, hero }: SaveSummary): PartyMember | undefined =>
  party.find(({ origin }) => HERO_ORIGINS.includes(plainName(origin))) ??
  party.find(({ origin }) => origin !== "" && plainName(origin) === plainName(hero)) ??
  party[0];

function cleaned(text: string, hero: string): string {
  return text.replace(ACTION, "($1)").replace(/<br\s*\/?>/g, " ").replace(TAG, "").replace(HERO_NAME, hero).replace(PARAMETER, "…").replace(/\s+/g, " ").trim();
}

function rollLabel({ isSuccess, isPassive, ability, skill }: Roll): string {
  const what = SKILLS[skill] ?? ABILITIES[ability];
  return `(${isPassive ? "Passive check" : "Dice roll"}${what ? `, ${what}` : ""}: ${isSuccess ? "success" : "failure"})`;
}

/** Conversations the player took part in, and the great scenes, where they may only listen. */
const isTold = ({ name, lines }: LoggedDialogue, { greatScenes }: GameData) =>
  lines.some((line) => line.isPlayer) || greatScenes.has(name);

/** The conversations up to a save, and the session it was made in. */
export interface SaveHistory {
  /** The save's id. */
  id: string;
  session: number;
  history: History<LoggedDialogue>;
}

/** What a session adds to a conversation. */
interface ToldPart {
  key: string;
  session: number;
  atSec: number;
  /** With the lines of this part only. */
  dialogue: LoggedDialogue;
  /** The conversation as its session leaves it, and where this part begins in it. */
  whole: LoggedLine[];
  start: number;
}

/**
 * The parts of each conversation, by its key. A save made during one holds the beginning of it. In
 * the same session, the next saves complete it; what is said in a later one is told there, as a part
 * of its own: the episode of the first one may be written already. The last save is right: when the
 * player went back and answered otherwise, the part begins with the first line that differs.
 */
function toldParts(histories: SaveHistory[], data: GameData): Map<string, ToldPart[]> {
  const parts = new Map<string, ToldPart[]>();
  for (const { session, history } of histories) {
    for (const { dialogue, atSec } of history) {
      const { key, lines } = dialogue;
      const earlier = (parts.get(key) ?? []).filter((part) => part.session < session);
      const start = sharedLines(earlier[earlier.length - 1]?.whole ?? [], lines);
      if (start === lines.length || !isTold(dialogue, data)) {
        parts.set(key, earlier);
        continue;
      }
      const others = earlier.filter((part) => part.start === start).length;
      const partKey = `${key}${start > 0 ? `+${start}` : ""}${others > 0 ? `~${others + 1}` : ""}`;
      parts.set(key, [...earlier, { key: partKey, session, atSec, dialogue: { ...dialogue, lines: lines.slice(start) }, whole: lines, start }]);
    }
  }
  return parts;
}

/** Who the player is: `origin` tells an origin character they play from a companion. */
export interface Hero {
  name: string;
  origin?: string;
}

/** The dialogue entries of these saves, by their id. The same conversation is written once. */
export async function dialogueBySave(files: GameFiles, histories: SaveHistory[], hero: Hero): Promise<Map<string, DialogueEntry[]>> {
  const parts = toldParts(histories, files.data);
  const entries = await dialogueEntries(files, [...parts.values()].flat(), hero);
  const upTo = ({ session, history }: SaveHistory) =>
    history.flatMap(({ dialogue }) => (parts.get(dialogue.key) ?? []).filter((part) => part.session <= session));
  return new Map(histories.map((save) => [save.id, upTo(save).flatMap((part) => entries.get(part.key) ?? [])]));
}

async function dialogueEntries({ data, texts }: GameFiles, parts: ToldPart[], hero: Hero): Promise<Map<string, DialogueEntry>> {
  const nameId = (line: LoggedLine) => data.nameByTemplate.get(line.template) ?? line.nameId;
  const dialogues = parts.map((part) => part.dialogue);
  const lines = dialogues.flatMap((d) => d.lines);
  await texts.load([...lines.flatMap((l) => [l.textId, nameId(l)]), ...dialogues.map((d) => d.regionId)]);

  const entries = new Map<string, DialogueEntry>();
  const nameOf = (line: LoggedLine) => {
    const name = texts.text(nameId(line));
    return name && cleaned(name, hero.name);
  };
  const heroNameId = data.nameByOrigin.get(hero.origin ?? "");
  const isCompanion = (line: LoggedLine) => data.nameByTemplate.has(line.template) && data.nameByTemplate.get(line.template) !== heroNameId;
  for (const { key, dialogue, atSec } of parts) {
    const spoken = toEntry(dialogue.lines, (line) => texts.speech(line), nameOf, isCompanion, hero.name);
    if (!spoken) continue;
    entries.set(key, {
      key,
      gameTime: atSec,
      gameDateLabel: `Day ${dialogue.day + 1}`,
      location: texts.text(dialogue.regionId),
      ...spoken,
    });
  }
  return entries;
}

function toEntry(
  lines: LoggedLine[],
  textOf: (line: LoggedLine) => string | undefined,
  nameOf: (line: LoggedLine) => string | undefined,
  isCompanion: (line: LoggedLine) => boolean,
  hero: string,
): Pick<DialogueEntry, "speaker" | "lines"> | null {
  /** `who` tells apart two characters without a name. */
  const spoken: { text: string; isPlayer: boolean; isNarrator: boolean; name: string; who: string }[] = [];
  for (const line of lines) {
    const last = spoken[spoken.length - 1];
    const text = line.roll ? rollLabel(line.roll) : cleaned(textOf(line) ?? "", hero);
    if (!text) continue;
    const { isPlayer, isNarrator } = line;
    const found = nameOf(line);
    const name = found || (isNarrator ? UNNAMED_NARRATOR : UNNAMED);
    const who = found || `${line.template}/${line.nameId}`;
    const isSameSpeaker = !isPlayer && !last?.isPlayer && last?.isNarrator === isNarrator && last.who === who;
    // The player chooses what a companion they control says: the choice is theirs, not the words.
    const isSpokenFor = isPlayer && found !== undefined && isCompanion(line);
    // The die goes with the answer or the thought it decides; the same speaker going on, with what they said.
    if (last && (line.roll || isSameSpeaker)) last.text += ` ${text}`;
    else spoken.push({ text: isSpokenFor ? `(spoken by ${name}) ${text}` : text, isPlayer: isPlayer || line.roll !== undefined, isNarrator, name, who });
  }
  if (!lines.some((line) => !line.roll && textOf(line))) return null;
  const heard = spoken.filter((line) => !line.isPlayer);
  const others = new Map(heard.filter((line) => !line.isNarrator).map((line) => [line.who, line.name]));
  return {
    speaker: [...new Set(others.values())].join(" & ") || heard[0]?.name || "The player alone",
    lines: spoken.map(({ text, isPlayer, isNarrator, name }): DialogueLine => {
      const isLabeled = !isPlayer && (isNarrator ? others.size > 0 : others.size > 1);
      return { isPlayer, text: isLabeled ? `${name}: ${text}` : text };
    }),
  };
}

/** What is said between two of the player's answers, down to its first and last words. */
function shortened(entry: DialogueEntry, room: number): DialogueEntry {
  const side = room / 2;
  const cut = (text: string) =>
    text.length <= room ? text : `${text.slice(0, side).replace(/\S*$/, "")}${LEFT_OUT}${text.slice(-side).replace(/^\S*/, "")}`;
  return { ...entry, lines: entry.lines.map((line) => (line.isPlayer ? line : { ...line, text: cut(line.text) })) };
}

/** The beginning and the end of a conversation. */
function abridged(entry: DialogueEntry, count: number): DialogueEntry {
  const { lines } = entry;
  if (lines.length <= count) return entry;
  return { ...entry, lines: [...lines.slice(0, count / 2), { isPlayer: false, text: LEFT_OUT }, ...lines.slice(-count / 2)] };
}

/** Ways to cut a conversation down, each shorter than the one before. */
const CUTS: ((entry: DialogueEntry) => DialogueEntry)[] = [
  ...SHORTENED_ROOMS.map((room) => (entry: DialogueEntry) => shortened(entry, room)),
  ...SHORTENED_LINES.map((count) => (entry: DialogueEntry) => abridged(shortened(entry, Math.min(...SHORTENED_ROOMS)), count)),
];

/**
 * The entries of an episode, cut down until they fit in what the writing service reads: past
 * that length, the end of the session would be lost. The longest conversations go first; the
 * player's answers stay whole as long as that is enough. If nothing else is, the shortest
 * conversations, which tell the least, lose all their lines. They stay in the episode: which ones
 * they are depends on the length of the texts, and an episode must be the same in every language.
 */
export function fittingEntries(entries: DialogueEntry[], maxChars: number): DialogueEntry[] {
  const fitted = [...entries];
  const sizeOf = (list: DialogueEntry[]) => formatTranscript(list, Number.POSITIVE_INFINITY).length;
  let size = sizeOf(entries);
  const longestFirst = entries.map((entry, i) => ({ i, size: sizeOf([entry]) })).sort((a, b) => b.size - a.size);
  for (const cut of CUTS) {
    for (const { i } of longestFirst) {
      if (size <= maxChars) return fitted;
      const shorter = cut(entries[i]);
      size -= sizeOf([fitted[i]]) - sizeOf([shorter]);
      fitted[i] = shorter;
      // One that repeats the one before is not in the prompt: only the whole tells the size.
      if (size <= maxChars) size = sizeOf(fitted);
    }
  }
  for (const { i } of longestFirst.reverse()) {
    if (size <= maxChars) break;
    size -= sizeOf([fitted[i]]);
    fitted[i] = { ...fitted[i], lines: [] };
    if (size <= maxChars) size = sizeOf(fitted);
  }
  return fitted;
}

/** The quests of the journal: neither the game's own counters, nor the story of a hero who is not the player's. */
function journal({ quests }: SaveStory, hero: PartyMember | undefined, data: GameData): { saved: SavedQuest; quest: GameQuest }[] {
  return quests.flatMap((saved) => {
    const quest = data.quests.get(saved.id);
    const heroOrigin = HERO_QUEST.exec(saved.id)?.[1];
    if (!quest?.isVisible || !saved.isUnlocked || (heroOrigin && !isSameOrigin(heroOrigin, hero))) return [];
    return [{ saved, quest }];
  });
}

const isSameOrigin = (origin: string, hero: PartyMember | undefined) => hero !== undefined && plainName(hero.origin) === plainName(origin);

/** The title, which some steps change. */
const titleIdOf = ({ saved, quest }: { saved: SavedQuest; quest: GameQuest }): string =>
  saved.steps.flatMap((step) => quest.steps.get(step)?.titleId ?? []).pop() ?? quest.titleId ?? "";

export interface ReadSave {
  summary: SaveSummary;
  story: SaveStory;
}

const entryKey = (quest: SavedQuest, step: string) => `${quest.id}/${step}`;

/**
 * The entries left out of the story: all that the first save holds is told in one episode,
 * which would be too long when the app comes late. Counted rather than measured, so that they
 * are the same in every language.
 */
function untoldEntries(saves: ReadSave[], data: GameData): Set<string> {
  if (saves.length === 0) return new Set();
  const first = saves.reduce((a, b) => (b.summary.realTimeMs < a.summary.realTimeMs ? b : a));
  const quests = journal(first.story, heroOf(first.summary), data).map(({ saved }) => saved);
  const countWith = (perQuest: number) => quests.reduce((sum, { steps }) => sum + Math.min(steps.length, perQuest), 0);
  let perQuest = Math.max(1, ...quests.map(({ steps }) => steps.length));
  while (perQuest > 1 && countWith(perQuest) > MAX_PAST_ENTRIES) perQuest--;
  return new Set(quests.flatMap((quest) => quest.steps.slice(0, -perQuest).map((step) => entryKey(quest, step))));
}

/** The facts recorded in each save, by the save's id. */
export async function progressBySave({ data, texts }: GameFiles, saves: Map<string, ReadSave>): Promise<Map<string, ProgressItem[]>> {
  const untold = untoldEntries([...saves.values()], data);
  const party = [...saves.values()].flatMap((s) => s.summary.party);
  await texts.load([
    ...[...saves.values()].flatMap(({ summary, story }) =>
      journal(story, heroOf(summary), data).flatMap((entry) => [
        titleIdOf(entry),
        ...entry.saved.steps.flatMap((step) => entry.quest.steps.get(step)?.textId ?? []),
      ]),
    ),
    ...party.flatMap((m) => m.classes.flatMap((c) => [data.classes.get(c.main) ?? "", data.classes.get(c.sub ?? "") ?? ""])),
    ...data.nameByOrigin.values(),
    ...data.difficulties.values(),
    ...ENEMIES.map((e) => e.nameId),
  ]);
  return new Map([...saves].map(([id, save]) => [id, progressItems({ data, texts }, save, untold)]));
}

function progressItems({ data, texts }: GameFiles, { summary, story }: ReadSave, untold: Set<string>): ProgressItem[] {
  const text = (id: string | undefined) => {
    const found = id && texts.text(id);
    return found && !EMPTY_TEXT.test(found) ? cleaned(found, summary.hero) : undefined;
  };
  const originName = (origin: string) => text(data.nameByOrigin.get(origin));
  const hero = heroOf(summary);

  const entries = journal(story, hero, data).flatMap((entry) => {
    const title = text(titleIdOf(entry));
    return entry.saved.steps.flatMap((step) => {
      const key = entryKey(entry.saved, step);
      if (untold.has(key)) return [];
      const detail = text(entry.quest.steps.get(step)?.textId);
      return title && detail ? [{ id: `quest:${key}`, text: `Journal entry, quest "${title}"`, detail }] : [];
    });
  });
  const team = Object.entries(COMPANION_FLAGS).flatMap(([origin, flag]) => {
    const name = originName(origin);
    return story.flags.has(flag) && name && !isSameOrigin(origin, hero)
      ? [{ id: `companion:${origin}`, text: `${name} is one of the player's companions` }]
      : [];
  });
  const enemies = ENEMIES.flatMap(({ id, flag, nameId }) => {
    const name = text(nameId);
    return story.flags.has(flag) && name ? [{ id: `enemy:${id}`, text: `Enemy defeated for good: ${name}` }] : [];
  });
  return [...entries, ...team, ...enemies, ...partyItems(summary, hero, originName), ...heroItems(hero, (c) => text(data.classes.get(c))), ...difficultyItems(summary, data, text)];
}

/** Who stands with the hero at the save; summons and guests, who have no origin, are left out. */
function partyItems({ party }: SaveSummary, hero: PartyMember | undefined, nameOf: (origin: string) => string | undefined): ProgressItem[] {
  const others = party.filter((m) => m !== hero).flatMap(({ origin }) => {
    const name = nameOf(origin);
    return name ? [{ origin, name }] : [];
  });
  if (others.length === 0) return [];
  const id = others.map((m) => m.origin).sort().join("+");
  return [{ id: `party:${id}`, text: `With the player at the end: ${others.map((m) => m.name).join(", ")}` }];
}

function heroItems(hero: PartyMember | undefined, classNameOf: (name: string) => string | undefined): ProgressItem[] {
  const classes = (hero?.classes ?? []).flatMap(({ main, sub }) => {
    const name = classNameOf(main);
    const subName = sub && classNameOf(sub);
    return name ? [{ id: `${main}/${sub ?? ""}`, name: subName ? `${name} (${subName})` : name }] : [];
  });
  if (classes.length === 0) return [];
  return [{ id: `class:${classes.map((c) => c.id).join("+")}`, text: `The player's class: ${classes.map((c) => c.name).join(", ")}` }];
}

function difficultyItems({ difficulty }: SaveSummary, data: GameData, text: (id: string | undefined) => string | undefined): ProgressItem[] {
  const keys = difficulty.map(difficultyKey);
  // Honour mode goes with a difficulty of its own.
  const key = keys.find((k) => k === "rulesethonour") ?? keys.find((k) => k.startsWith("difficulty"));
  const name = text(data.difficulties.get(key ?? ""));
  return key && name ? [{ id: `difficulty:${key}`, text: `Difficulty of the game: ${name}` }] : [];
}

/** The journal at each save, by the save's id. */
export async function questsBySave({ data, texts }: GameFiles, saves: Map<string, ReadSave>): Promise<Map<string, Quest[]>> {
  const journals = [...saves].map(([id, { summary, story }]) => ({ id, hero: summary.hero, entries: journal(story, heroOf(summary), data) }));
  const objectiveIds = ({ saved }: { saved: SavedQuest }) => {
    const id = saved.isClosed ? undefined : data.objectives.get(saved.objective);
    return id ? [id] : [];
  };
  await texts.load(journals.flatMap(({ entries }) => entries.flatMap((entry) => [titleIdOf(entry), ...objectiveIds(entry)])));
  return new Map(
    journals.map(({ id, hero, entries }) => [
      id,
      entries.flatMap((entry): Quest[] => {
        const name = texts.text(titleIdOf(entry));
        if (!name) return [];
        const objectives = objectiveIds(entry).flatMap((objective) => texts.text(objective) ?? []);
        return [{
          id: entry.saved.id,
          name: cleaned(name, hero),
          status: entry.saved.isClosed ? "completed" : "active",
          objectives: objectives.map((o) => cleaned(o, hero)),
          language: texts.language,
        }];
      }),
    ]),
  );
}
