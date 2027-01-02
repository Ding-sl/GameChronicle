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

type PlayedLine = QuestTree["sequences"][number];
const sequenceKey = (s: PlayedLine) => `${s.dialog}/${s.name}`;
const logKey = (l: QuestTree["logs"][number]) => `${l.objective}/${l.name}`;

/** Folder of the random encounters: the game empties one of them when its place is used again. */
const ENCOUNTERS = "eventPlaces";
const isEncounter = ({ dialog }: PlayedLine) => dialog.split("/").includes(ENCOUNTERS);

/**
 * Whether the story of a save goes on from `before`. Nothing leaves the tree but the encounters,
 * and no time goes back: otherwise an older save was loaded between the two.
 */
function goesOnFrom({ sequences, logs }: QuestTree, before: QuestTree): boolean {
  const played = new Map(sequences.map((s) => [sequenceKey(s), s.time]));
  const received = new Map(logs.map((l) => [logKey(l), l.time]));
  return (
    before.logs.every((l) => (received.get(logKey(l)) ?? Number.NEGATIVE_INFINITY) >= l.time) &&
    before.sequences.every((s) => (played.get(sequenceKey(s)) ?? (isEncounter(s) ? s.time : Number.NEGATIVE_INFINITY)) >= s.time)
  );
}

/** The keys of the lines played up to each save, those the game has forgotten since included. `trees`: oldest save first. */
export function playedKeys(trees: Map<string, QuestTree>): Map<string, string[]> {
  const known: { tree: QuestTree; keys: string[] }[] = [];
  return new Map(
    [...trees].map(([id, tree]) => {
      const before = [...known].reverse().find((save) => goesOnFrom(tree, save.tree));
      const keys = [...new Set([...(before?.keys ?? []), ...tree.sequences.map(sequenceKey)])];
      known.push({ tree, keys });
      return [id, keys];
    }),
  );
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
      id: `log:${path}/${name}`,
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
