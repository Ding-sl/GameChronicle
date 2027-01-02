import { isSameQuestState } from "./journal";
import { mayComeBack, type DismissedThread } from "./threads";
import { episodePlaytimeSec, type EpisodeSource } from "./timeline";
import type { Language } from "./language";
import type { CharacterSummary, Death, DialogueEntry, ProgressItem, Quest } from "./types";

/** Bump when prompts change so existing texts count as outdated. */
export const PROMPT_VERSION = 6;
/** Version of the texts stored without one: that of every release from before it was recorded. */
export const UNRECORDED_PROMPT_VERSION = 6;
/** Bump when only the status prompt changes: rewrites "Statut" alone. */
export const STATUS_PROMPT_VERSION = 3;
/** Bump when only the chapter prompt changes: rewrites the chapter summaries alone. */
export const CHAPTER_PROMPT_VERSION = 1;
/** Open threads kept when the quest journal is known (shown apart) or not. */
const MAX_THREADS_WITH_JOURNAL = 3;
const MAX_THREADS = 6;
/** Removed threads recalled to the model, the latest ones: the list only grows. */
const MAX_DISMISSED_THREADS = 30;
/** Keeps one call within a comfortable context size. */
const MAX_TRANSCRIPT_CHARS = 60_000;

export interface EpisodeText {
  title: string;
  summary: string;
}

export interface StatusText {
  whereNow: string;
  openThreads: string[];
}

export const EPISODE_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Short, evocative episode title, without a number" },
    summary: {
      type: "string",
      description: "The episode's story, 40 to 90 words; one or two sentences if almost nothing happened",
    },
  },
  required: ["title", "summary"],
  additionalProperties: false,
};

export const CHAPTER_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Short, evocative chapter title, without a number" },
    summary: { type: "string", description: "The chapter's story, 60 to 120 words" },
  },
  required: ["title", "summary"],
  additionalProperties: false,
};

export const STATUS_SCHEMA = {
  type: "object",
  properties: {
    whereNow: {
      type: "string",
      description: "Where the character stands, one or two sentences, addressed to the player",
    },
    openThreads: {
      type: "array",
      items: { type: "string" },
      description: "Pending leads, most important first, one short sentence each; the prompt gives the maximum",
    },
  },
  required: ["whereNow", "openThreads"],
  additionalProperties: false,
};

/** Notes on part of a long session, for a model that cannot read it whole (see writer.ts). */
export const DIGEST_SCHEMA = {
  type: "object",
  properties: {
    notes: { type: "string", description: "The notes, 60 to 120 words, in the order things happened" },
  },
  required: ["notes"],
  additionalProperties: false,
};

/** Language names as the model reads them in the (English) prompt. */
const LANGUAGE_IN_PROMPT: Record<Language, string> = {
  fr: "French",
  en: "English",
  "zh-CN": "Simplified Chinese",
  ru: "Russian",
  es: "Spanish",
  "pt-BR": "Brazilian Portuguese",
};

/** How to address the player and narrate, in each writing language. */
const STYLE: Record<Language, string> = {
  fr: "Address the player informally as \"tu\" and narrate in the passé composé.",
  en: "Address the player as \"you\" and narrate in the simple past.",
  "zh-CN": "Address the player as 你 and narrate events as completed actions. For length limits given in words, count about two characters per word.",
  ru: "Address the player informally as \"ты\" and narrate in the past tense.",
  es: "Use neutral Spanish. Address the player informally as \"tú\" and narrate in the pretérito indefinido.",
  "pt-BR": "Address the player as \"você\" and narrate in the pretérito perfeito.",
};

/**
 * The system prompt, which sets the writing language for every text of a call.
 * `hasProgress`: the game records progress (quests, choices) instead of a journal; its
 * rules are added, and the text for games without it stays as it was.
 */
export function systemPrompt(language: Language, hasProgress = false): string {
  const name = LANGUAGE_IN_PROMPT[language];
  return `You are the chronicler of one player's video game playthrough. You write in ${name}, in the second person, in the tone of a sober adventure story. ${STYLE[language]}

${hasProgress ? `Your material is the game's progress recorded in the saves (quests started or completed, choices, bosses defeated) and, when there is one, a transcript of dialogue.` : `Your material is a transcript of dialogue extracted from the saves.`} Lines marked "You" are the ones the player chose; they reveal the player's decisions and attitude. The others are NPCs. The header of each exchange gives the in-game date, the place when it changes, then the NPC's name: these names and places come from the game's data and are exact. The transcript is in the game's own language, which may differ from ${name}. Keep names of people and places as written, with two exceptions: when the transcript is in another language than ${name}, use the official name from the ${name} version of the game only when you are certain of it; and a generic English name (a role rather than a proper name, such as "Guard") may be translated. When the header gives no name ("NPC", sometimes followed by a technical id), work out who it is from the content, the hint in brackets (voice type · quest id) and your knowledge of the game; if you are not reasonably sure, describe the character without naming them.

Rules:
- Be brief: the player must be able to reread the whole chronicle in one or two minutes.
- Invent no event and do not interpret beyond what the lines say. ${hasProgress ? "When a session has no dialogue, tell it from the game progress and the save locations; when neither shows anything, write a single sentence about the places visited" : "When a session has no dialogue (exploration, dungeon, character creation), write a single sentence about the places visited"}; never say that there was no dialogue or that nobody spoke.
- When two episodes contradict each other, the most recent one wins: a task completed later is no longer pending.
- Keep what matters: encounters, quests received or completed, choices, rewards. Ignore greetings, repetitions and ambient lines.
- No raw statistics and no technical jargon (save, script, mod, start cell).
- The quest journal, when given, comes from the saves and is authoritative: a quest listed as completed or stopped is no longer pending, and the objectives listed are the current ones. Quest names and objectives may be in the game's language or in English; render them in ${name}. "…" marks a name the game fills in at play time.
${hasProgress ? `${PROGRESS_RULE}\n` : ""}- The player's notes are authoritative: if they correct a fact, follow them. Notes may be in any language.
- Earlier episodes may be written in another language; write in ${name} regardless.`;
}

const PROGRESS_RULE = `- The game progress, when given, comes from the saves and is authoritative, but the saves do not record the order of events within a session. Official texts from the game (quest descriptions, ending summaries) may be written by the hero in the first person or addressed to the hero: retell what matters in the second person, briefly, without quoting them. A choice or outcome given only by the game's internal label (such as "warehouse › chose help") says no more than its words: use it only as far as it is clear, and add no detail to it.`;

function formatPlaytime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;
}

function entryBody(entry: DialogueEntry): string {
  const lines: string[] = [];
  for (const line of entry.lines) {
    const text = `${line.isPlayer ? "  You: " : "  "}${line.text}`;
    // Players often re-ask the same question: keep each line once.
    if (!lines.includes(text)) lines.push(text);
  }
  return lines.join("\n");
}

/** The place is only repeated when it changes, to keep the transcript short. */
function entryHeader(entry: DialogueEntry, isNewPlace: boolean): string {
  const who = entry.speaker ?? (entry.speakerId ? `NPC ${entry.speakerId}` : "NPC");
  const hint = entry.lines.find((l) => l.hint)?.hint;
  const where = isNewPlace && entry.location ? ` · ${entry.location}` : "";
  // Games without an in-game date nor places give no bracket at all.
  const when = `${entry.gameDateLabel}${where}`.replace(/^ · /, "");
  return `${when ? `[${when}] ` : ""}${who}${hint ? ` [${hint}]` : ""}`;
}

/** One block per exchange that has lines, without the repetitions. */
function transcriptBlocks(entries: DialogueEntry[]): string[] {
  const blocks: string[] = [];
  let previousBody = "";
  let previousPlace: string | undefined;
  for (const entry of entries) {
    const body = entryBody(entry);
    // A module leaves the lines out of what an episode has no room for.
    if (!body) continue;
    if (body === previousBody) continue; // same line repeated (greetings, barks)
    previousBody = body;
    const isNewPlace = entry.location !== undefined && entry.location !== previousPlace;
    if (entry.location) previousPlace = entry.location;
    blocks.push(`${entryHeader(entry, isNewPlace)}\n${body}`);
  }
  return blocks;
}

export function formatTranscript(entries: DialogueEntry[], maxChars = MAX_TRANSCRIPT_CHARS): string {
  const kept: string[] = [];
  let size = 0;
  for (const block of transcriptBlocks(entries)) {
    size += block.length;
    if (size > maxChars) {
      kept.push("[… transcript truncated …]");
      break;
    }
    kept.push(block);
  }
  return kept.join("\n\n");
}

function questLine(quest: Quest): string {
  return quest.objectives.length > 0 ? `${quest.name} — ${quest.objectives.join("; ")}` : quest.name;
}

/** What changed in the quest journal between two saves; null when either is unknown. */
export function formatQuestChanges(before: Quest[] | undefined, after: Quest[] | undefined): string | null {
  if (!before || !after) return null;
  const previous = new Map(before.map((q) => [q.id, q]));
  const lines: string[] = [];
  for (const quest of after) {
    const prev = previous.get(quest.id);
    if (isSameQuestState(prev, quest)) continue;
    if (quest.status === "completed") {
      if (prev?.status !== "completed") lines.push(`- Completed: ${quest.name}`);
    } else if (quest.status === "ended") {
      if (prev?.status !== "ended") lines.push(`- Stopped without being completed: ${quest.name}`);
    } else if (prev?.status !== "active") {
      lines.push(`- Started: ${questLine(quest)}`);
    } else {
      const fresh = quest.objectives.filter((o) => !prev.objectives.includes(o));
      if (fresh.length > 0) lines.push(`- New objective: ${quest.name} — ${fresh.join("; ")}`);
    }
  }
  return lines.length > 0 ? lines.join("\n") : "(no change)";
}

/** Active quests with their current objectives, then the names of finished ones. */
export function formatJournal(quests: Quest[]): string {
  const active = quests.filter((q) => q.status === "active").map((q) => `- ${questLine(q)}`);
  const finished = quests.filter((q) => q.status !== "active").map((q) => q.name);
  return [
    active.length > 0 ? active.join("\n") : "(no active quest)",
    finished.length > 0 ? `Finished (completed or stopped): ${finished.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function describeEpisode(ep: EpisodeSource): string {
  const date = new Date(ep.endRealMs).toLocaleDateString("en-US", {
    weekday: "long", day: "numeric", month: "long",
  });
  const levels =
    ep.levelEnd === undefined
      ? ""
      : ep.levelStart === undefined || ep.levelStart === ep.levelEnd
        ? `, level ${ep.levelEnd}`
        : `, level ${ep.levelStart} → ${ep.levelEnd}`;
  const playtimeSec = episodePlaytimeSec(ep);
  const playtime = playtimeSec === undefined ? "" : `, about ${formatPlaytime(playtimeSec)} of play`;
  return [
    `Episode ${ep.number}, played on ${date}${playtime}${levels}.`,
    ep.locations.length > 0
      ? `Save locations, in order: ${ep.locations.join(" → ")}.`
      : "Save locations: none with a name.",
  ].join("\n");
}

export interface PriorEpisode {
  number: number;
  title: string;
  summary: string;
  note?: string;
  /** The player corrected its text, or the text was written from their correction. */
  isCorrected?: boolean;
}

/** A complete chapter, told by its own summary instead of its episodes. */
export interface PriorChapter {
  number: number;
  firstEpisode: number;
  lastEpisode: number;
  title: string;
  summary: string;
}

/** What came before, oldest first: chapter summaries, then the episodes since. */
export interface PriorStory {
  chapters: PriorChapter[];
  episodes: PriorEpisode[];
}

export const NO_PRIOR_STORY: PriorStory = { chapters: [], episodes: [] };

function formatChapter(c: PriorChapter): string {
  return `Chapter ${c.number} (episodes ${c.firstEpisode} to ${c.lastEpisode}) — ${c.title}\n${c.summary}`;
}

const CORRECTED_MARK =
  "(The player corrected this episode: its facts are authoritative, even over the dialogue and the saves. What it says is over is no longer pending.)";

function formatEpisode(p: PriorEpisode): string {
  return `Episode ${p.number} — ${p.title}\n${p.summary}${p.isCorrected ? `\n${CORRECTED_MARK}` : ""}${p.note ? `\nPlayer's note: ${p.note}` : ""}`;
}

function formatPrior({ chapters, episodes }: PriorStory): string {
  if (chapters.length === 0 && episodes.length === 0) return "(none, this is the start of the playthrough)";
  return [...chapters.map(formatChapter), ...episodes.map(formatEpisode)].join("\n\n");
}

/**
 * The first session, when nobody has spoken yet, is the character creation. Quests that
 * appear in the journal then are started by the game and its mods on their own, not by
 * the player: they are left out of its prompt. A death tells that the game has begun.
 */
function isOpening(episode: EpisodeSource): boolean {
  return (
    episode.number === 1 && episode.entries.length === 0 && !episode.progressNew?.length && !episode.deathsNew?.length
  );
}

function progressLine(item: ProgressItem): string {
  return item.detail ? `- ${item.text}\n  Game text: ${item.detail}` : `- ${item.text}`;
}

/** What the game recorded as new during the episode; null for games without progress. */
export function formatProgress(items: ProgressItem[] | undefined): string | null {
  if (!items) return null;
  return items.length > 0 ? items.map(progressLine).join("\n") : "(no change)";
}

const nameList = (deaths: Death[]) => deaths.map((d) => d.name).join(", ");

/** The dead told apart by killer, each group with its rule; empty when nobody died. */
function formatDeaths(title: string, deaths: Death[], rules: { byPlayer: string; byOthers: string }): string {
  const byPlayer = deaths.filter((d) => d.isByPlayer);
  const byOthers = deaths.filter((d) => !d.isByPlayer);
  const lines = [
    ...(byPlayer.length > 0 ? [`- Killed by the player: ${nameList(byPlayer)}. ${rules.byPlayer}`] : []),
    ...(byOthers.length > 0 ? [`- Dead, but not known to be by the player's hand: ${nameList(byOthers)}. ${rules.byOthers}`] : []),
  ];
  return lines.length > 0 ? `\n${title}\n${lines.join("\n")}\n` : "";
}

/** The player may have seen nothing of it: the chronicle must not be what tells them. */
const HIDDEN_DEATH_RULE =
  "The player may not know it: never say nor hint that they are dead or gone, unless the dialogue, an earlier episode or the player's note says so. Only avoid presenting them as waiting for the player or as someone to see again.";

const episodeDeaths = (episode: EpisodeSource) =>
  formatDeaths("DEATHS DURING THIS EPISODE (from the saves, authoritative)", episode.deathsNew ?? [], {
    byPlayer: "Tell it, even when the dialogue stops before, but leave out a mere beast or henchman that matters to no part of the story. The order of these deaths, how and why are not recorded: neither state nor suggest any of it.",
    byOthers: HIDDEN_DEATH_RULE,
  });

/** The dead whom "Statut" could take for someone waiting: those who have spoken. */
export const deadSpeakers = (last: EpisodeSource | undefined): Death[] =>
  (last?.deathsEnd ?? []).filter((d) => d.hasSpoken);

const statusDeaths = (last: EpisodeSource | undefined) =>
  formatDeaths("CHARACTERS DEAD AT THE LAST SAVE (from the save, authoritative)", deadSpeakers(last), {
    byPlayer: "They expect nothing from the player any more.",
    byOthers: HIDDEN_DEATH_RULE,
  });

const OPENING_INSTRUCTION =
  "This session is the start of the playthrough, before any dialogue: the character creation. Write a single sentence saying that the adventure begins, with the save locations if any is given; nothing else.";

/** How a prompt gives the session's material, when not whole up to the usual limit. */
export interface MaterialOptions {
  /** Notes that stand for the material, too long for the model. */
  digest?: string;
  maxTranscriptChars?: number;
}

/** The player's own text of an episode that has to be written again (played since, note edited). */
const correctionSection = ({ title, summary }: EpisodeText) =>
  `The player corrected the text of this episode. Their version below is authoritative, even over the material that follows: keep the facts it gives, contradict none of them, and add only what happened after it or what the player's note asks for.
Player's version: ${title}
${summary}
`;

const digestSection = (digest: string) =>
  `\nNOTES ON THE SESSION, IN ORDER (taken from the saves and the dialogue, too long to be given whole)\n${digest}\n`;

/** What an episode is told from, block by block in order (see writer.ts). */
export function episodeMaterial(episode: EpisodeSource): string[] {
  if (isOpening(episode)) return [];
  const questChanges = formatQuestChanges(episode.journalStart, episode.journalEnd);
  return [
    ...(questChanges ? [`Quest journal changes during the session:\n${questChanges}`] : []),
    ...(episode.progressNew ?? []).map((item) => `Game progress during the session:\n${progressLine(item)}`),
    ...transcriptBlocks(episode.entries),
  ];
}

/** Same for "Statut". */
export function statusMaterial(last: EpisodeSource | undefined): string[] {
  if (!last) return [];
  const ongoing = last.journalEnd ? [] : (last.progressEnd ?? []).filter((p) => p.isOngoing);
  return [
    ...(last.journalEnd ? [`Quest journal at the last save:\n${formatJournal(last.journalEnd)}`] : []),
    ...ongoing.map((item) => `Quest under way at the last save:\n${progressLine(item)}`),
    ...transcriptBlocks(last.entries),
  ];
}

/** Same for a chapter: its episodes. */
export const chapterMaterial = (episodes: PriorEpisode[]): string[] => episodes.map(formatEpisode);

/** Asks for notes on one part of a session too long for the model. */
export function digestPrompt(
  gameName: string,
  character: CharacterSummary,
  part: { text: string; number: number; total: number },
  language: Language,
): string {
  return `Game: ${gameName}. Character: ${character.name}.

This is part ${part.number} of ${part.total} of the material of a text to write later. Do not write that text: take notes on this part, for someone who will not see it. Keep, in order, the encounters (with names and places), the quests received, advanced or completed, the player's choices, the rewards, and what is left to do. State only what is in the part.

PART ${part.number} OF ${part.total}
${part.text}

Write the notes in ${LANGUAGE_IN_PROMPT[language]}, 60 to 120 words.`;
}

export function episodePrompt(
  gameName: string,
  character: CharacterSummary,
  episode: EpisodeSource,
  prior: PriorStory,
  note: string | undefined,
  language: Language,
  { digest, maxTranscriptChars, correction }: MaterialOptions & { correction?: EpisodeText } = {},
): string {
  const isFirst = isOpening(episode);
  const questChanges = isFirst ? null : formatQuestChanges(episode.journalStart, episode.journalEnd);
  const progress = formatProgress(episode.progressNew);
  const material = `${questChanges ? `\nQUEST JOURNAL CHANGES DURING THIS EPISODE (from the saves)\n${questChanges}\n` : ""}${progress ? `\nGAME PROGRESS DURING THIS EPISODE (from the saves)\n${progress}\n` : ""}
DIALOGUE TRANSCRIPT OF THIS EPISODE
${episode.entries.length > 0 ? formatTranscript(episode.entries, maxTranscriptChars) : "(no dialogue recorded during this session)"}
`;
  return `Game: ${gameName}. Character: ${character.name}.

PREVIOUS EPISODES
${formatPrior(prior)}

EPISODE TO WRITE
${describeEpisode(episode)}
${isFirst && !correction ? `${OPENING_INSTRUCTION}\n` : ""}${correction ? correctionSection(correction) : ""}${note ? `Player's note on this episode: ${note}\n` : ""}${episodeDeaths(episode)}${digest === undefined ? material : digestSection(digest)}
Write the title and the story of this episode only, in ${LANGUAGE_IN_PROMPT[language]}, without repeating the previous episodes.`;
}

/**
 * How many open threads "Statut" keeps. With a journal, its quests are shown apart,
 * so the threads are only the leads it does not cover.
 */
export function maxOpenThreads(last: EpisodeSource | undefined): number {
  return last?.journalEnd ? MAX_THREADS_WITH_JOURNAL : MAX_THREADS;
}

function threadsInstruction(hasJournal: boolean): string {
  return hasJournal
    ? `The player sees the active quests of the journal apart, so do not list them: as open threads, give at most ${MAX_THREADS_WITH_JOURNAL} leads from the dialogue that the quest journal does not cover (promises made, items to bring back, people to tell), most important first, or none.`
    : `Then list at most ${MAX_THREADS} quests and leads still pending that are worth picking up again (missions given, promises made, items to bring back, people to tell), most important first.`;
}

/**
 * The threads the player removed, and what to make of them (see `mayComeBack`); null when
 * there are none.
 */
function dismissedSection(
  dismissed: DismissedThread[],
  last: EpisodeSource | undefined,
): { list: string; instruction: string } | null {
  if (dismissed.length === 0) return null;
  const isEarlier = (d: DismissedThread) => mayComeBack(d, last);
  const kept = dismissed.slice(0, MAX_DISMISSED_THREADS);
  const lines = kept.map((d) => `- ${d.text.replace(/\s+/g, " ")}${isEarlier(d) ? " (removed before the last session)" : ""}`);
  return {
    list: `\nLEADS THE PLAYER REMOVED (done, not worth picking up, or wrong)\n${lines.join("\n")}\n`,
    instruction: ` Never give a lead the player removed again, even in other words, nor say that it is pending.${kept.some(isEarlier) ? " Those marked as removed before the last session may come back, but only if that session clearly brings them up again." : ""}`,
  };
}

export function statusPrompt(
  gameName: string,
  character: CharacterSummary,
  story: PriorStory,
  last: EpisodeSource | undefined,
  language: Language,
  { digest, maxTranscriptChars, dismissed = [] }: MaterialOptions & { dismissed?: DismissedThread[] } = {},
): string {
  const removed = dismissedSection(dismissed, last);
  const journal = last?.journalEnd;
  // With a journal, it already says which quests are under way.
  const ongoing = journal ? undefined : last?.progressEnd?.filter((p) => p.isOngoing);
  const level = character.level === undefined ? "" : ` (level ${character.level})`;
  // A save may have no named place (technical cell, or a game that records none): say
  // nothing then, or the model writes that the save point has no name.
  const place = character.location ? `\nLocation of the last save: ${character.location}.` : "";
  const placeRule = character.location
    ? "(the location of the last save is authoritative)"
    : "(take the place only from the chronicle, and never mention saves or save points)";
  const material = `${journal ? `\nQUEST JOURNAL AT THE LAST SAVE (from the save)\n${formatJournal(journal)}\n` : ""}${ongoing ? `\nQUESTS UNDER WAY AT THE LAST SAVE (from the save)\n${ongoing.length > 0 ? ongoing.map(progressLine).join("\n") : "(none)"}\n` : ""}
DIALOGUE OF THE LAST SESSION
${last && last.entries.length > 0 ? formatTranscript(last.entries, maxTranscriptChars) : "(none)"}
`;
  return `Game: ${gameName}. Character: ${character.name}${level}.${place}

FULL CHRONICLE
${formatPrior(story)}
${statusDeaths(last)}${digest === undefined ? material : digestSection(digest)}${removed?.list ?? ""}
For a player coming back after a long break: say in one or two sentences where they are and what they were doing ${placeRule}. ${threadsInstruction(journal !== undefined)} Leave out what has clearly been done and mere ambient scenes.${removed?.instruction ?? ""} Write in ${LANGUAGE_IN_PROMPT[language]}.`;
}

export function chapterPrompt(
  gameName: string,
  character: CharacterSummary,
  chapter: { number: number; episodes: PriorEpisode[] },
  earlier: PriorChapter[],
  language: Language,
  digest?: string,
): string {
  const first = chapter.episodes[0]?.number;
  const last = chapter.episodes[chapter.episodes.length - 1]?.number;
  return `Game: ${gameName}. Character: ${character.name}.
${earlier.length > 0 ? `\nEARLIER CHAPTERS\n${earlier.map(formatChapter).join("\n\n")}\n` : ""}
CHAPTER ${chapter.number} TO SUM UP (episodes ${first} to ${last})
${digest ?? chapterMaterial(chapter.episodes).join("\n\n")}

Give this chapter a title and tell its story in 60 to 120 words, from these episodes only: the main turns, the quests taken up or finished, the people who matter. It will stand for these episodes when the player rereads the chronicle and as context for the next episodes. Write in ${LANGUAGE_IN_PROMPT[language]}.`;
}
