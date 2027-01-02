/**
 * What a save tells, in the game's words: conversations, journal entries and quests. See
 * docs/kingdom-come-2.md#episodes.
 */
import type { Language } from "../../language";
import type { DialogueEntry, DialogueLine, ProgressItem, Quest, QuestStatus } from "../../types";
import type { Characters } from "./characters";
import type { QuestOutcomes, QuestTree } from "./saveFile";
import type { LogKind, QuestScripts, ScriptLine, ScriptQuest } from "./scripts";
import type { GameTexts } from "./texts";

/** Father Godwin, whom the player plays for parts of the game. */
const GODWIN_PLAYED = "BOHUTA_PLAYER";
/** The player's roles: Henry, whoever is played, Godwin. */
const PLAYER_ROLES = new Set(["HENRY", "HRAC", GODWIN_PLAYED]);
/** Quests played as Godwin from end to end; in the others, the dialogue tells when he is. */
const GODWIN_QUESTS = new Set(["posledniPomazani", "zoufalaObranaZaBohutu"]);

export interface GameFiles {
  scripts: QuestScripts;
  characters: Characters;
  texts: GameTexts;
}

const sequenceKey = (s: QuestTree["sequences"][number]) => `${s.dialog}/${s.name}`;
const logKey = (l: QuestTree["logs"][number]) => `${l.objective}/${l.name}`;

/** Folder of the random encounters: the game empties one of them when its place is used again. */
const ENCOUNTERS = "eventPlaces";
const isEncounter = (key: string) => key.split("/").includes(ENCOUNTERS);

/** The lines played and the journal entries received, by key, with the time each came last. */
type Moments = Map<string, number>;
const LOG_PREFIX = "log:";

const momentsOf = ({ sequences, logs }: QuestTree): Moments =>
  new Map([
    ...sequences.map((s): [string, number] => [sequenceKey(s), s.time]),
    ...logs.map((l): [string, number] => [LOG_PREFIX + logKey(l), l.time]),
  ]);

/** An earlier save: what it has, and what its story has with the encounters forgotten since. */
interface EarlierSave {
  own: Moments;
  story: Moments;
  /** The encounters of its story. */
  encounters: string[];
}

interface Comparison {
  /** Nothing shows that an older save was loaded between the two. */
  mayGoOn: boolean;
  sharedCount: number;
  /** Time of the last thing both have from before they part: up to there, they tell one story. */
  sharedUntil: number;
}

/**
 * Nothing leaves a save but the encounters, which never come back at their old time, a time only
 * goes forward, and what changed in between came before all that is new: when this does not hold, an
 * older save was loaded. A few lines are dated weeks ahead by the game, so the latest time of a save
 * says nothing.
 */
function compareSaves(save: Moments, { own, story }: EarlierSave): Comparison {
  let sharedCount = 0;
  let firstNew = Number.POSITIVE_INFINITY;
  for (const [key, time] of save) {
    const timeBefore = own.get(key);
    if (timeBefore === time) sharedCount++;
    else if (timeBefore === undefined || timeBefore < time) firstNew = Math.min(firstNew, time);
  }
  let lastChanged = Number.NEGATIVE_INFINITY;
  let firstGivenUp = Number.POSITIVE_INFINITY;
  for (const [key, time] of story) {
    const timeNow = save.get(key);
    if (timeNow === time) continue;
    lastChanged = Math.max(lastChanged, time);
    if (timeNow === undefined ? !isEncounter(key) : timeNow < time) firstGivenUp = Math.min(firstGivenUp, time);
  }
  const parting = Math.min(firstNew, firstGivenUp);
  let sharedUntil = Number.NEGATIVE_INFINITY;
  for (const [key, time] of save) {
    if (time < parting && time > sharedUntil && own.get(key) === time) sharedUntil = time;
  }
  return { mayGoOn: firstGivenUp === Number.POSITIVE_INFINITY && lastChanged <= firstNew, sharedCount, sharedUntil };
}

/** Adds to a story what another one has up to a time: only encounters can be missing. */
function takeOver(story: Moments, from: Moments, until: number): void {
  for (const [key, time] of from) if (time <= until && !story.has(key)) story.set(key, time);
}

/**
 * The story up to each save, the encounters the game has forgotten since included: those from before
 * it parts with any earlier save, and all those of the one it goes on from, which is the one it
 * shares the most with, or the latest of these. `trees`: oldest save first.
 */
export function storiesBySave(trees: Map<string, QuestTree>): Map<string, ReadonlyMap<string, number>> {
  const earlier: EarlierSave[] = [];
  const knownTimes = new Map<string, Set<number>>();
  const stories = new Map<string, Moments>();
  for (const [id, tree] of trees) {
    const own = momentsOf(tree);
    const story = new Map(own);
    const knownCount = [...own].filter(([key, time]) => knownTimes.get(key)?.has(time)).length;
    let previous: { story: Moments; sharedCount: number } | undefined;
    for (const save of [...earlier].reverse()) {
      // None shares more than all that is known: past that one, only another encounter matters.
      const isPreviousFound = previous?.sharedCount === knownCount;
      if (isPreviousFound && save.encounters.every((key) => story.has(key) || previous?.story.has(key))) continue;
      const { mayGoOn, sharedCount, sharedUntil } = compareSaves(own, save);
      takeOver(story, save.story, sharedUntil);
      if (mayGoOn && sharedCount > (previous?.sharedCount ?? -1)) previous = { story: save.story, sharedCount };
    }
    // An encounter met again since has its time in the one it goes on from.
    for (const [key, time] of previous?.story ?? []) if (!own.has(key)) story.set(key, time);
    for (const [key, time] of own) knownTimes.set(key, (knownTimes.get(key) ?? new Set()).add(time));
    earlier.push({ own, story, encounters: [...story.keys()].filter(isEncounter) });
    stories.set(id, story);
  }
  return stories;
}

/**
 * The first save of each encounter that the newest one has forgotten: whether it is still told
 * depends on all the saves since. `trees`: oldest save first.
 */
export function savesOfForgottenEncounters(trees: Map<string, QuestTree>): Set<string> {
  const newest = new Set([...trees.values()].pop()?.sequences.map(sequenceKey));
  const firstSaves = new Map<string, string>();
  for (const [id, { sequences }] of trees) {
    for (const key of sequences.map(sequenceKey)) {
      if (!firstSaves.has(key) && !newest.has(key) && isEncounter(key)) firstSaves.set(key, id);
    }
  }
  return new Set(firstSaves.values());
}

interface PlayedSequence {
  /** Index of the first save that has it. */
  save: number;
  lines: ScriptLine[];
  quest?: ScriptQuest;
}

/**
 * The dialogue entry of each sequence played in one of these saves, by key; sequences that
 * are not conversations, or whose lines have no text, are missing. A save only knows when a
 * sequence was played last: its time is the earliest one found. `trees`: oldest save first,
 * without those of abandoned branches, where things came in another order.
 */
export async function dialogueEntries(files: GameFiles, trees: QuestTree[]): Promise<Map<string, DialogueEntry>> {
  const played = new Map<string, PlayedSequence>();
  const times = new Map<string, number>();
  for (const { sequence, save } of trees.flatMap((tree, save) => tree.sequences.map((sequence) => ({ sequence, save })))) {
    const key = sequenceKey(sequence);
    const known = times.get(key);
    times.set(key, Math.min(known ?? Number.POSITIVE_INFINITY, sequence.time));
    if (known !== undefined) continue;
    const conversation = await files.scripts.conversation(sequence.dialog);
    const lines = conversation?.sequence(sequence.name);
    if (lines?.length) played.set(key, { save, lines, quest: conversation?.quest });
  }

  const allLines = [...played.values()].flatMap((p) => p.lines);
  const texts = await files.texts.find("text_ui_dialog.xml", allLines.map((l) => l.textId));
  const roles = [...new Set(allLines.map((l) => l.role))];
  const nameIds = new Map(roles.map((role) => [role, files.characters.nameIdOf(role)]));
  const names = await files.texts.find("text_ui_soul.xml", [...nameIds.values()].filter((id) => id !== undefined));
  const questNames = await questTexts(files, [...played.values()].map((p) => p.quest));
  const nameOf = (role: string) => names.get(nameIds.get(role) ?? "");

  const entries = new Map<string, DialogueEntry>();
  let previous: PlayedSequence | undefined;
  const timeOf = (key: string) => times.get(key) ?? 0;
  for (const [key, sequence] of [...played].sort(([a], [b]) => timeOf(a) - timeOf(b))) {
    const { save, lines, quest } = sequence;
    const entry = toEntry(lines, texts, nameOf);
    if (!entry) continue;
    // Named when it changes, as the transcript has a limited length, and again for each save:
    // an episode may start at any of them.
    const isNamedBefore = previous?.save === save && previous.quest?.id === quest?.id;
    previous = sequence;
    const questName = isNamedBefore ? undefined : quest && questNames.get(quest.nameId);
    const hints = [
      ...(questName ? [`quest: ${questName}`] : []),
      ...(lines.some((l) => l.role === GODWIN_PLAYED) ? [`the player plays ${nameOf(GODWIN_PLAYED) ?? "Godwin"}, not Henry`] : []),
    ];
    if (hints.length > 0) entry.lines[0].hint = hints.join(" · ");
    entries.set(key, { key, gameTime: timeOf(key), gameDateLabel: "", ...entry });
  }
  return entries;
}

function toEntry(
  lines: ScriptLine[],
  texts: Map<string, string>,
  nameOf: (role: string) => string | undefined,
): Pick<DialogueEntry, "speaker" | "speakerId" | "lines"> | null {
  const spoken = lines.flatMap(({ role, textId }) => {
    const text = texts.get(textId);
    return text ? [{ role, text }] : [];
  });
  if (spoken.length === 0) return null;
  const others = [...new Set(spoken.map((l) => l.role).filter((role) => !PLAYER_ROLES.has(role)))].sort();
  const label = (role: string) => nameOf(role) ?? `NPC ${role}`;
  return {
    ...(others.length === 0
      ? { speaker: "The player alone" }
      : others.length > 1 || nameOf(others[0])
        ? { speaker: others.map(label).join(" & ") }
        : { speakerId: others[0] }),
    lines: spoken.map(({ role, text }): DialogueLine => {
      const isPlayer = PLAYER_ROLES.has(role);
      return { isPlayer, text: others.length > 1 && !isPlayer ? `${label(role)}: ${text}` : text };
    }),
  };
}

const questTexts = (files: GameFiles, quests: (ScriptQuest | undefined)[]) =>
  files.texts.find("text_ui_quest.xml", quests.flatMap((q) => q?.nameId ?? []));

/** A journal entry received, with its objective and quest. */
interface ReceivedLog {
  id: string;
  time: number;
  kind: LogKind;
  objectivePath: string;
  objectiveNameId: string;
  textId?: string;
  quest: ScriptQuest;
}

/** In the order they came; those of objectives outside any quest are left out. */
async function receivedLogs(scripts: QuestScripts, tree: QuestTree): Promise<ReceivedLog[]> {
  const received: ReceivedLog[] = [];
  for (const { objective: path, name, time } of tree.logs) {
    const found = await scripts.objective(path);
    const log = found?.objective.logs.get(name);
    if (!found?.quest || !log) continue;
    received.push({
      id: LOG_PREFIX + logKey({ objective: path, name, time }),
      time,
      kind: log.kind,
      objectivePath: path,
      objectiveNameId: found.objective.nameId,
      textId: log.textId,
      quest: found.quest,
    });
  }
  return received.sort((a, b) => a.time - b.time);
}

const LOG_LABEL: Record<LogKind, string> = {
  none: "",
  started: "new objective",
  updated: "objective updated",
  completed: "objective completed",
  canceled: "objective dropped or failed",
};

/** Whether the last of an objective's entries closes it: it may be given again after. */
function isOver(entries: ReceivedLog[]): boolean {
  const last = Math.max(...entries.map((e) => e.time));
  return entries.some((e) => e.time === last && (e.kind === "completed" || e.kind === "canceled"));
}

/** The entries of each objective that change its state, by path, in the order they came. */
function byObjective(logs: ReceivedLog[]): Map<string, ReceivedLog[]> {
  const entries = new Map<string, ReceivedLog[]>();
  for (const log of logs) {
    if (log.kind !== "none") entries.set(log.objectivePath, [...(entries.get(log.objectivePath) ?? []), log]);
  }
  return entries;
}

/** The journal entries of several saves, with their texts: looked up at once, as each search reads the whole table. */
async function journals(
  files: GameFiles,
  trees: Map<string, QuestTree>,
): Promise<{ logs: Map<string, ReceivedLog[]>; texts: Map<string, string> }> {
  const logs = new Map<string, ReceivedLog[]>();
  for (const [id, tree] of trees) logs.set(id, await receivedLogs(files.scripts, tree));
  const textIds = [...logs.values()].flat().flatMap((l) => [l.textId ?? "", l.objectiveNameId, l.quest.nameId]);
  return { logs, texts: await files.texts.find("text_ui_quest.xml", textIds) };
}

/** The journal entries received up to each save, by the save's id. */
export async function progressBySave(files: GameFiles, trees: Map<string, QuestTree>): Promise<Map<string, ProgressItem[]>> {
  const { logs, texts } = await journals(files, trees);
  return new Map([...logs].map(([id, received]) => [id, progressItems(received, texts)]));
}

/**
 * The entries in the hero's own words. What an objective asked for is left out once it is
 * over: its last entry says it again, in the past. Without a text for that one, it stays, as over.
 */
function progressItems(received: ReceivedLog[], texts: Map<string, string>): ProgressItem[] {
  const told = received.filter((log) => texts.has(log.textId ?? ""));
  const objectives = byObjective(told);
  const allObjectives = byObjective(received);
  return told.flatMap((log) => {
    if (log.kind === "started" && isOver(objectives.get(log.objectivePath) ?? [])) return [];
    const detail = texts.get(log.textId ?? "");
    if (!detail) return [];
    const isClosedSince = log.kind === "started" && isOver(allObjectives.get(log.objectivePath) ?? []);
    const label = isClosedSince ? "objective given, over since" : LOG_LABEL[log.kind];
    const objective = label && texts.get(log.objectiveNameId);
    const about = `${GODWIN_QUESTS.has(log.quest.id) ? " (played as Father Godwin, not Henry)" : ""}${objective ? `, ${label} "${objective}"` : ""}`;
    return [{ id: log.id, text: `Journal entry, quest "${texts.get(log.quest.nameId) ?? log.quest.id}"${about}`, detail }];
  });
}

/** Objectives whose last entry leaves them to be done, in the order they came. */
const openObjectives = (logs: ReceivedLog[]): string[] =>
  [...byObjective(logs).values()].flatMap((entries) => (isOver(entries) ? [] : [entries[0].objectiveNameId]));

/** The quests at each save, by the save's id. */
export async function questsBySave(
  files: GameFiles,
  saves: Map<string, { tree: QuestTree; outcomes: QuestOutcomes }>,
  language: Language,
): Promise<Map<string, Quest[]>> {
  const { logs, texts } = await journals(files, new Map([...saves].map(([id, { tree }]) => [id, tree])));
  return new Map([...saves].map(([id, { outcomes }]) => [id, quests(logs.get(id) ?? [], texts, outcomes, language)]));
}

/** The quests the journal has entries for, in the order they came. */
function quests(received: ReceivedLog[], texts: Map<string, string>, outcomes: QuestOutcomes, language: Language): Quest[] {
  const byQuest = new Map<string, ReceivedLog[]>();
  for (const log of received) byQuest.set(log.quest.id, [...(byQuest.get(log.quest.id) ?? []), log]);
  const completed = new Set(outcomes.completed);
  const failed = new Set(outcomes.failed);
  return [...byQuest].flatMap(([id, logs]) => {
    const name = texts.get(logs[0].quest.nameId);
    if (!name) return [];
    const status: QuestStatus = completed.has(id) ? "completed" : failed.has(id) ? "ended" : "active";
    const open = status === "active" ? openObjectives(logs).flatMap((o) => texts.get(o) ?? []) : [];
    return [{ id, name, status, objectives: [...new Set(open)], language }];
  });
}
