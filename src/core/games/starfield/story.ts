/**
 * What the saves of a playthrough tell, in the game's words: conversations, journal entries,
 * quests, places, skills. See docs/starfield.md#episodes.
 */
import type { Language, Localized } from "../../language";
import type { DialogueEntry, DialogueLine, ProgressItem, Quest, QuestStatus } from "../../types";
import { keyOf } from "../bethesda/forms";
import { languageOfTexts } from "./gameFiles";
import type { GameTexts } from "./gameTexts";
import type { Perk, QuestTexts, SceneLine } from "./records";
import type { JournalState, QuestState, SaidLines } from "./saveState";

/** A save, with what was read from it. */
export interface ReadSave<T> {
  file: string;
  universe: number;
  state: T;
}

/** What the game carried over from one universe to the next, when it did, is not new there. */
const RESTART_SHARE = 0.5;

/** Whether most of what a save held is gone from the first one of the next universe. */
function isStartedOver(before: ReadonlySet<string>, after: ReadonlySet<string>): boolean {
  let lost = 0;
  for (const id of before) if (!after.has(id)) lost++;
  return lost > before.size * RESTART_SHARE;
}

/**
 * Follows a playthrough through its universes. Going through the Unity may start the
 * conversations and the quests over: what is played again then happens again, under an id of its
 * own (`prefix`), and what was told before stays.
 */
class Universes {
  prefix = "";
  private last: { universe: number; ids: ReadonlySet<string> } | null = null;

  /** True when the story starts over at this save, the first one of its universe. */
  enter(universe: number, ids: ReadonlySet<string>): boolean {
    const { last } = this;
    const isOver = last !== null && universe !== last.universe && isStartedOver(last.ids, ids);
    this.last = { universe, ids };
    if (isOver) this.prefix = `universe${universe}/`;
    return isOver;
  }
}

/** Whether a save was read, cannot be, or could not be this time. */
export type Reading = "read" | "damaged" | "locked";

/**
 * The saves on both sides of each passage through the Unity: only they tell whether the story
 * started over, as all may have been played again by the next ones. A damaged save gives way to
 * its neighbour. `sureUntil`: from this index of `saves` on, one that is locked leaves the answer open.
 * `saves`: oldest first, without those of abandoned branches.
 */
export async function findPassages<T extends { universe: number }>(
  saves: T[],
  readingOf: (save: T) => Promise<Reading>,
): Promise<{ around: T[]; sureUntil: number }> {
  const around: T[] = [];
  for (let i = 1; i < saves.length; i++) {
    const { universe } = saves[i];
    if (universe === saves[i - 1].universe) continue;
    for (const side of [saves.slice(0, i).reverse(), saves.slice(i).filter((s) => s.universe === universe)]) {
      for (const save of side) {
        const reading = await readingOf(save);
        if (reading === "locked") return { around, sureUntil: i };
        if (reading === "damaged") continue;
        around.push(save);
        break;
      }
    }
  }
  return { around, sureUntil: saves.length };
}

/** The same order on every PC, unlike the alphabet of its language. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const saidKeys = ({ said }: SaidLines): string[] =>
  Object.entries(said).flatMap(([plugin, ids]) => ids.map((objectId) => keyOf({ plugin, objectId })));

/** Looks up the lines said and their quests. */
export async function findDialogue(texts: GameTexts, states: SaidLines[]): Promise<void> {
  const keys = new Set(states.flatMap(saidKeys));
  await texts.find("lines", keys);
  await texts.find("quests", [...keys].flatMap((key) => texts.line(key)?.quest ?? []));
}

/** Who has spoken in a scene up to a save. */
interface SceneCast {
  hasCharacter: boolean;
  hasPlayer: boolean;
}

interface SaidLine extends SceneLine {
  key: string;
}

const byOrder = (a: SaidLine, b: SaidLine) =>
  a.order.reduce((found, value, i) => found || value - b.order[i], 0) || compare(a.key, b.key);

/**
 * The dialogue up to each save, by its file. `saves`: oldest first, without those of abandoned
 * branches. A save only says which lines were said, not when: they come save after save, then in
 * the order of the quests and of the scenes. The lines of a scene that is not told yet wait: they
 * come with those that make it worth telling.
 */
export function dialogueBySave(saves: ReadSave<SaidLines>[], texts: GameTexts): Map<string, DialogueEntry[]> {
  const universes = new Universes();
  const entries: DialogueEntry[] = [];
  let told = new Set<string>();
  const out = new Map<string, DialogueEntry[]>();
  for (const { file, universe, state } of saves) {
    const said = new Set(saidKeys(state));
    if (universes.enter(universe, said)) told = new Set();
    const casts = new Map<string, SceneCast>();
    const scenes = new Map<string, SaidLine[]>();
    for (const key of said) {
      const line = texts.line(key);
      if (!line) continue;
      if (!told.has(key)) scenes.set(line.scene, [...(scenes.get(line.scene) ?? []), { key, ...line }]);
      const cast = casts.get(line.scene) ?? { hasCharacter: false, hasPlayer: false };
      casts.set(line.scene, {
        hasCharacter: cast.hasCharacter || line.speaker?.isCharacter === true,
        hasPlayer: cast.hasPlayer || !line.speaker,
      });
    }
    const isStory = (line: SceneLine) => texts.quest(line.quest)?.kind === "story";
    const isTold = ([line]: SaidLine[]) => {
      const cast = casts.get(line.scene);
      if (!cast) return false;
      // The name of some characters is not found: in a quest, the player's answers count all the same.
      return isStory(line) ? cast.hasCharacter || cast.hasPlayer : cast.hasCharacter && cast.hasPlayer;
    };
    const rankOf = (line: SceneLine) => state.questRanks[line.quest] ?? Number.MAX_SAFE_INTEGER;
    const inOrder = [...scenes.values()]
      .filter(isTold)
      .sort(([a], [b]) => rankOf(a) - rankOf(b) || compare(a.quest, b.quest) || compare(sceneRank(a), sceneRank(b)) || compare(a.scene, b.scene));
    // Named once per quest and per save, as the transcript has a limited length: an episode may
    // start at any of them.
    let named: string | undefined;
    for (const lines of inOrder) {
      for (const { key } of lines) told.add(key);
      const quest = isStory(lines[0]) ? lines[0].quest : undefined;
      const entry = toEntry(lines.sort(byOrder), quest && quest !== named ? texts.quest(quest)?.name : null);
      named = quest ?? named;
      const first = lines.map((l) => l.key).sort()[0];
      entries.push({ key: `${universes.prefix}${lines[0].scene}/${first}`, gameTime: entries.length, gameDateLabel: "", ...entry });
    }
    out.set(file, [...entries]);
  }
  return out;
}

function toEntry(lines: SaidLine[], questName: string | null | undefined): Pick<DialogueEntry, "speaker" | "speakerId" | "lines"> {
  const label = ({ name, id }: NonNullable<SceneLine["speaker"]>) => name ?? `NPC ${id}`;
  const others = [...new Map(lines.flatMap(({ speaker }) => (speaker ? [[label(speaker), speaker] as const] : []))).values()];
  return {
    ...(others.length === 0
      ? { speaker: "The player alone" }
      : others.length > 1 || others[0].name
        ? { speaker: others.map(label).join(" & ") }
        : { speakerId: others[0].id }),
    lines: lines.map(({ speaker, text }, i): DialogueLine => ({
      text: fillText(speaker && others.length > 1 ? `${label(speaker)}: ${text}` : text, () => null),
      isPlayer: !speaker,
      ...(i === 0 && questName ? { hint: `quest: ${questName}` } : {}),
    })),
  };
}

/** "MQ101_008_Barrett" comes before "MQ101_008B_Pirates". */
const sceneRank = ({ sceneName }: SceneLine) => sceneName.toLowerCase().replace(/_/g, " ");

/** What the game fills in when it shows a text, and could not be found. */
const UNKNOWN_VALUE = "…";

/**
 * A text of the game as the player reads it: `<Alias=Target>` gives way to who or what fills the
 * role, counters (`<Global=Found>/<Global=Total>`) and layout tags go.
 */
export function fillText(text: string, nameOf: (role: string) => string | null): string {
  return text
    .replace(/\s*\(?<Global=[^>]*>\s*\/\s*(?:<Global=[^>]*>|\d+)\)?/gi, "")
    .replace(/<\/?(?:br|p)\b[^>]*>/gi, " ")
    .replace(/<\/?(?:b|i|u|font)\b[^>]*>/gi, "")
    .replace(/<Alias(?:\.(?:Current|Short)?Name)?=([^>]*)>/gi, (_, role: string) => nameOf(role.trim()) ?? UNKNOWN_VALUE)
    .replace(/<[A-Za-z.]+(?:=[^>]*)?>/g, UNKNOWN_VALUE)
    .replace(/\s+/g, " ")
    .trim();
}

/** Looks up the quests of these saves, with what fills their roles, the places and the skills. */
export async function findJournal(texts: GameTexts, states: JournalState[]): Promise<void> {
  const quests = states.flatMap((s) => s.quests);
  await texts.find("quests", quests.map((q) => q.form));
  const inJournal = quests.filter((q) => (texts.quest(q.form)?.kind ?? "none") !== "none");
  const roles = inJournal.flatMap((q) => q.aliases.flatMap(([, form, base]) => [form, base]));
  await texts.find("names", [...roles, ...states.flatMap((s) => s.places.map(([form]) => form))].filter((form) => form !== null));
  await texts.find("perks", states.flatMap((s) => s.playerForms));
}

/** Name of who or what fills a role of a quest in a save. */
const roleNames = (quest: QuestState, about: QuestTexts, texts: GameTexts) => (role: string) => {
  const id = about.aliases[role.toLowerCase()];
  const filled = quest.aliases.find(([alias]) => alias === id);
  return filled ? ((texts.name(filled[2] ?? "") ?? texts.name(filled[1] ?? ""))?.name ?? null) : null;
};

const SHOWN = 1;
const DONE = new Set([2, 3]);
const FAILED = new Set([4, 5]);
/** The player saw it: some objectives are closed before they ever show. */
const SEEN = new Set([1, 3, 5]);

interface KnownQuest {
  state: QuestState;
  about: QuestTexts;
  fill: (text: string) => string;
}

/** The quests of a save the game's files know, in the order they came. */
function knownQuests({ quests }: JournalState, texts: GameTexts): KnownQuest[] {
  return quests
    .flatMap((state) => {
      const about = texts.quest(state.form);
      return about ? [{ state, about, fill: (text: string) => fillText(text, roleNames(state, about, texts)) }] : [];
    })
    .sort((a, b) => (a.state.rank ?? Number.MAX_SAFE_INTEGER) - (b.state.rank ?? Number.MAX_SAFE_INTEGER) || compare(a.state.form, b.state.form));
}

const isInJournal = ({ state, about }: KnownQuest) => about.kind === "story" && state.objectives.some(([, s]) => SEEN.has(s));

function questItems(state: JournalState, texts: GameTexts): ProgressItem[] {
  return knownQuests(state, texts).flatMap((quest): ProgressItem[] => {
    const { state: q, about, fill } = quest;
    if (about.kind === "activity") {
      return q.objectives.flatMap(([index, s]) =>
        DONE.has(s) && about.objectives[index]
          ? [{ id: `activity:${q.form}/${index}`, text: `Activity done: ${fill(about.objectives[index])}` }]
          : [],
      );
    }
    if (!isInJournal(quest)) return [];
    const entries = new Map([...q.stages].sort((a, b) => a - b).flatMap((stage) => {
      const entry = about.stages[stage];
      return entry ? [[entry.id, entry.text] as const] : [];
    }));
    return [...entries].map(([id, text]) => ({
      id: `log:${q.form}/${id}`,
      text: `Journal entry, quest "${fill(about.name ?? "")}"`,
      detail: fill(text),
    }));
  });
}

const PERK_LABEL: Record<Perk["kind"], string> = { background: "Background of the hero", trait: "Trait of the hero", skill: "Skill learned" };

function perkItems({ playerForms }: JournalState, texts: GameTexts): ProgressItem[] {
  const perks = playerForms.flatMap((form) => {
    const perk = texts.perk(form);
    return perk ? [{ form, ...perk }] : [];
  });
  return (["background", "trait", "skill"] as const).flatMap((kind) =>
    perks.filter((p) => p.kind === kind).map((p) => ({ id: `${kind}:${p.form}`, text: `${PERK_LABEL[kind]}: ${p.name}` })),
  );
}

/** What the game calls the inside of any ship: no place of its own. */
const SHIP_INTERIOR = "Ship";

/** Places with a name, once each: the same one may be several forms of the game. */
function placeItems({ places }: JournalState, texts: GameTexts): ProgressItem[] {
  const items = new Map<string, ProgressItem>();
  for (const [form] of [...places].sort(([a, hourA], [b, hourB]) => hourA - hourB || compare(a, b))) {
    const found = texts.name(form);
    if (found && found.english !== SHIP_INTERIOR && !items.has(found.english)) items.set(found.english, { id: `place:${form}`, text: `Place entered for the first time: ${found.name}` });
  }
  return [...items.values()];
}

/** The game's counters worth a word, by their name in the saves. */
const COUNTERS: [name: string, label: string][] = [
  ["People Killed", "people killed"],
  ["Creatures Killed", "creatures killed"],
  ["Ships Destroyed", "ships destroyed"],
  ["Systems Visited", "star systems visited"],
  ["Planets Landed On", "planets landed on"],
  ["Planets Fully Surveyed", "planets fully surveyed"],
];

/**
 * One line for all the counters that moved since the session before. Its id holds both ends: were
 * the session before to end on another save, what is said here would no longer be right.
 */
function counterItems({ statistics }: JournalState, before: JournalState | undefined): ProgressItem[] {
  const added = COUNTERS.flatMap(([name, label]) => {
    const value = statistics[name] ?? 0;
    const previous = before?.statistics[name] ?? 0;
    // Lower than before: the game started counting again.
    const difference = value >= previous ? value - previous : value;
    return difference > 0 ? [`${label} ${difference}`] : [];
  });
  if (added.length === 0) return [];
  const totals = (counted: Record<string, number> = {}) => COUNTERS.map(([name]) => counted[name] ?? 0).join("/");
  const id = `counters:${totals(before?.statistics)}>${totals(statistics)}`;
  return [{ id, text: `Counted by the game during the session: ${added.join(", ")}` }];
}

/** The passages through the Unity, New Game+ in the game's menus. */
const universeItems = (universe: number): ProgressItem[] =>
  Array.from({ length: universe }, (_, i) => ({
    id: `universe:${i + 1}`,
    text: `The hero went through the Unity${i === 0 ? "" : " again"}: the same adventure goes on in another universe, where people, places and quests may begin anew`,
  }));

/**
 * The progress at the last save of each session (`ends`), by its file. `saves`, oldest first, has
 * them and those around the passages through the Unity.
 */
export function progressBySave(saves: ReadSave<JournalState>[], ends: ReadonlySet<string>, texts: GameTexts): Map<string, ProgressItem[]> {
  const universes = new Universes();
  const out = new Map<string, ProgressItem[]>();
  let previous: JournalState | undefined;
  for (const { file, universe, state } of saves) {
    const quests = questItems(state, texts);
    universes.enter(universe, new Set(quests.map((q) => q.id)));
    if (!ends.has(file)) continue;
    out.set(file, [
      ...universeItems(universe),
      ...perkItems(state, texts),
      ...quests.map((item) => ({ ...item, id: `${universes.prefix}${item.id}` })),
      ...placeItems(state, texts),
      ...counterItems(state, previous),
    ]);
    previous = state;
  }
  return out;
}

const ACTIVITIES: Localized = {
  fr: "Activités", en: "Activities", "zh-CN": "活动", ru: "Занятия", es: "Actividades", "pt-BR": "Atividades",
};
const CONTRACTS: Localized = {
  fr: "Contrats en cours", en: "Contracts under way", "zh-CN": "进行中的合约", ru: "Текущие контракты", es: "Contratos en curso", "pt-BR": "Contratos em andamento",
};

function statusOf({ isEnabled, isCompleted, objectives }: QuestState): QuestStatus {
  if (isCompleted) return "completed";
  // Stopped by the game, it may keep an objective shown.
  if (!isEnabled) return "ended";
  const isOpen = objectives.some(([, s]) => s === SHOWN);
  return !isOpen && objectives.some(([, s]) => FAILED.has(s)) ? "ended" : "active";
}

/** The journal of a save: quests one by one, activities and contracts in one line each. */
export function questsOf(state: JournalState, texts: GameTexts, language: Language): Quest[] {
  const known = knownQuests(state, texts);
  const textLanguage = languageOfTexts(language);
  const openObjectives = ({ state: q, about, fill }: KnownQuest) =>
    q.objectives.flatMap(([index, s]) => (s === SHOWN && about.objectives[index] ? [fill(about.objectives[index])] : []));
  const story = known.filter(isInJournal).map(({ state: q, about, fill }, i): Quest => {
    const status = statusOf(q);
    const objectives = status === "active" ? openObjectives({ state: q, about, fill }) : [];
    return { id: q.form, name: fill(about.name ?? "") || `Quest ${i + 1}`, status, objectives: [...new Set(objectives)], language: textLanguage };
  });
  const underWay = known.filter(({ state: q }) => q.isEnabled && !q.isCompleted && q.objectives.some(([, s]) => s === SHOWN));
  const group = (id: string, name: Localized, objectives: string[]): Quest[] =>
    objectives.length > 0
      ? [{ id, name: name[language], status: "active", objectives: [...new Set(objectives)], ...(textLanguage === language ? { language } : {}) }]
      : [];
  return [
    ...story,
    ...group("activities", ACTIVITIES, underWay.filter((q) => q.about.kind === "activity").flatMap(openObjectives)),
    ...group("contracts", CONTRACTS, underWay.filter((q) => q.about.kind === "contract").map(({ about, fill }) => fill(about.name ?? ""))),
  ];
}
