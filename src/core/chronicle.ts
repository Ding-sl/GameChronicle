import { chapterOf, groupChapters } from "./chapters";
import { AppError } from "./errors";
import { isPlayerText, restoreVersion, withCorrection, withPreviousVersion, type CorrectionDraft } from "./history";
import type { Io } from "./io";
import { FALLBACK_LANGUAGE, type Language } from "./language";
import {
  CHAPTER_PROMPT_VERSION,
  CHAPTER_SCHEMA,
  chapterMaterial,
  chapterPrompt,
  deadSpeakers,
  digestPrompt,
  EPISODE_SCHEMA,
  episodeMaterial,
  episodePrompt,
  maxOpenThreads,
  PROMPT_VERSION,
  STATUS_PROMPT_VERSION,
  STATUS_SCHEMA,
  statusMaterial,
  statusPrompt,
  systemPrompt,
  UNRECORDED_PROMPT_VERSION,
  type EpisodeText,
  type PriorChapter,
  type PriorEpisode,
  type PriorStory,
  type StatusText,
} from "./prompts";
import { isServer, type Writer } from "./services";
import {
  changeDismissed,
  loadChronicle,
  loadDismissed,
  loadNotes,
  loadTodos,
  saveChronicle,
  settledDismissed,
  sha256,
  type Chronicle,
  type Notes,
  type StoredEpisode,
} from "./store";
import { dismissedThreads, keepThreads, restoreThreads, type DismissedThread } from "./threads";
import type { Todo } from "./todos";
import { buildEpisodes, type EpisodeSource } from "./timeline";
import type { BackupReport, CharacterSummary, Death, GameModule, ProgressItem } from "./types";
import { warn } from "./warnings";
import { writeTask, type WritingTask } from "./writer";

export interface EpisodeView extends EpisodeSource {
  text?: StoredEpisode;
  /**
   * Text missing, written from older material or unaware of a death; the player's own only
   * counts new material.
   */
  isOutdated: boolean;
  /** Saves, dialogue or note changed since the text, whatever the prompt version. */
  isMaterialNew: boolean;
  /** That of the stored text while the material is unreadable. */
  sourceHash: string;
}

export interface ChronicleView {
  character: CharacterSummary;
  episodes: EpisodeView[];
  chronicle: Chronicle;
  notes: Notes;
  /** The player's to-do list; read here for display only, never written by an update. */
  todos: Todo[];
  /** Threads the player removed from "Statut", those put back included. */
  dismissed: DismissedThread[];
  /** Notes whose episode no longer exists (kept, never deleted). */
  orphanNotes: [string, string][];
  isStatusOutdated: boolean;
}

export type Progress =
  | { step: "backup" }
  | { step: "episode"; number: number; total: number; title?: string }
  | { step: "chapter"; number: number }
  | { step: "status" }
  /** Saves copied, nothing written (`isBackupOnly`). */
  | { step: "postponed"; backup: BackupReport }
  /**
   * `durationMs`: the whole update, backup included, as the user waited for it. No `backup`
   * after a correction, which copies nothing.
   */
  | { step: "done"; written: number; wroteStatus: boolean; durationMs: number; backup?: BackupReport };

async function episodeHash(ep: EpisodeSource, note: string | undefined, promptVersion = PROMPT_VERSION): Promise<string> {
  return sha256(
    JSON.stringify({
      v: promptVersion,
      saves: ep.saves.map((s) => s.file),
      entries: ep.entries.map((e) => e.key),
      // Absent for games without progress, which keeps their hashes unchanged.
      progress: ep.progressNew?.map((p) => p.id),
      note: note ?? "",
    }),
  );
}

/**
 * Whether a text was written without one of these deaths. They are kept apart from the
 * hashes, and only count when added: deaths that can no longer be read or named never make a
 * text outdated.
 */
const hasUntoldDeaths = (text: { deaths?: string[] } | undefined, deaths: Death[] = []) =>
  deaths.some(({ id }) => !text?.deaths?.includes(id));

/** The `deaths` of a text told from these; nothing when there is none. */
const recordedDeaths = (deaths: Death[] = []) => (deaths.length > 0 ? { deaths: deaths.map((d) => d.id) } : {});

/**
 * The episode with another stored text: whether it is outdated follows from its hashes. A
 * text with a hash of its own, neither the current one nor the former text's, is taken as
 * written from older material until the view is loaded again.
 */
export function withText(ep: Omit<EpisodeView, "isOutdated">, text: StoredEpisode | undefined): EpisodeView {
  const isMaterialNew =
    text?.sourceHash !== ep.sourceHash && (ep.isMaterialNew || text?.sourceHash !== ep.text?.sourceHash);
  const isUnaware = !ep.isUnreadable && hasUntoldDeaths(text, ep.deathsNew);
  const isOutdated = text && isPlayerText(text) ? isMaterialNew : text?.sourceHash !== ep.sourceHash || isUnaware;
  return { ...ep, text, isMaterialNew, isOutdated };
}

/** The episode with the hashes of its current material, compared with those of its text. */
async function withHashes(ep: EpisodeSource, text: StoredEpisode | undefined, note: string | undefined): Promise<EpisodeView> {
  const sourceHash = await episodeHash(ep, note);
  const textVersion = text?.promptVersion ?? UNRECORDED_PROMPT_VERSION;
  const hashAtTextVersion = textVersion === PROMPT_VERSION ? sourceHash : await episodeHash(ep, note, textVersion);
  return withText({ ...ep, text, sourceHash, isMaterialNew: text?.sourceHash !== hashAtTextVersion }, text);
}

/** The player's own text, with nothing new to tell: no update rewrites it, not even a full one. */
export const isKeptCorrection = (ep: EpisodeView) => ep.text !== undefined && isPlayerText(ep.text) && !ep.isOutdated;

/** What the chapter summaries and the status depend on: a correction or a death leaves the hash as it was. */
function toldFrom({ id, text }: EpisodeView): string | string[] {
  if (!text) return id;
  if (!text.correction && !text.deaths) return text.sourceHash;
  return [text.sourceHash, ...(text.correction ? [text.title, text.summary] : []), ...(text.deaths ?? [])];
}

/** An episode waiting for its material to be read is not part of the story yet. */
const isWaiting = (ep: EpisodeView) => ep.isUnreadable === true && !ep.text;

/** Episodes the next update writes: missing or outdated, with readable material. */
export function countEpisodesToWrite(episodes: EpisodeView[]): number {
  return episodes.filter((ep) => ep.isOutdated && !ep.isUnreadable).length;
}

async function statusHash(episodes: EpisodeView[]): Promise<string> {
  return sha256(
    JSON.stringify({
      v: PROMPT_VERSION,
      s: STATUS_PROMPT_VERSION,
      e: episodes.filter((e) => !isWaiting(e)).map(toldFrom),
    }),
  );
}

async function isStatusOutdated(episodes: EpisodeView[], status: Chronicle["status"]): Promise<boolean> {
  if (status?.sourceHash !== (await statusHash(episodes))) return true;
  return hasUntoldDeaths(status, deadSpeakers(episodes[episodes.length - 1]));
}

/** Covers the source of each of the chapter's episodes, like the status hash. */
async function chapterHash(episodes: EpisodeView[]): Promise<string> {
  return sha256(
    JSON.stringify({
      v: PROMPT_VERSION,
      c: CHAPTER_PROMPT_VERSION,
      e: episodes.map(toldFrom),
    }),
  );
}

/** The saves before and after each episode: what changed between them happened in it. */
function boundarySaves(episodes: EpisodeSource[]): string[] {
  const ends = episodes.map((ep) => ep.saves[ep.saves.length - 1].file);
  const starts = episodes.flatMap((ep) => ep.previousSaveFile ?? []);
  return [...new Set([...starts, ...ends])];
}

/**
 * Adds the quest journal before and after each episode. Optional material: a game
 * without journals, or a failure, leaves the episodes as they are.
 */
async function withJournals(
  io: Io,
  game: GameModule,
  characterId: string,
  episodes: EpisodeSource[],
  language: Language,
): Promise<EpisodeSource[]> {
  if (!game.readJournals || episodes.length === 0) return episodes;
  try {
    const journals = await game.readJournals(io, characterId, boundarySaves(episodes), language);
    return episodes.map((ep) => ({
      ...ep,
      // No save before the first episode: the journal starts empty.
      journalStart: ep.previousSaveFile ? journals.get(ep.previousSaveFile) : [],
      journalEnd: journals.get(ep.saves[ep.saves.length - 1].file),
    }));
  } catch (error) {
    warn("quests", "Quest journals not read", error);
    return episodes;
  }
}

/**
 * Adds the progress items that appeared during each episode and those at its end; an
 * episode whose progress cannot be read is marked so. Only ids count for the hashes, so the
 * texts' language does not make episodes outdated.
 */
async function withProgress(
  io: Io,
  game: GameModule,
  characterId: string,
  episodes: EpisodeSource[],
  language: Language,
): Promise<EpisodeSource[]> {
  if (!game.readProgress || episodes.length === 0) return episodes;
  let progress = new Map<string, ProgressItem[]>();
  try {
    progress = await game.readProgress(io, characterId, boundarySaves(episodes), language);
  } catch (error) {
    warn("progress", "Game progress not read", error);
  }
  return episodes.map((ep) => {
    const end = progress.get(ep.saves[ep.saves.length - 1].file);
    // No save before the first episode: everything at its end is new.
    const start = ep.previousSaveFile ? progress.get(ep.previousSaveFile) : [];
    if (!end || !start) return { ...ep, isUnreadable: true };
    const before = new Set(start.map((p) => p.id));
    return { ...ep, progressNew: end.filter((p) => !before.has(p.id)), progressEnd: end };
  });
}

/**
 * Adds the characters who died during each episode and those dead at its end. Optional
 * material, like the journals: what cannot be read is left out.
 */
async function withDeaths(
  io: Io,
  game: GameModule,
  characterId: string,
  episodes: EpisodeSource[],
): Promise<EpisodeSource[]> {
  if (!game.readDeaths || episodes.length === 0) return episodes;
  try {
    const deaths = await game.readDeaths(io, characterId, boundarySaves(episodes));
    return episodes.map((ep) => {
      const end = deaths.get(ep.saves[ep.saves.length - 1].file);
      // No save before the first episode: every death at its end is new.
      const start = ep.previousSaveFile ? deaths.get(ep.previousSaveFile) : [];
      if (!end) return ep;
      const before = new Set(start?.map((d) => d.id));
      return { ...ep, deathsNew: start && end.filter((d) => !before.has(d.id)), deathsEnd: end };
    });
  } catch (error) {
    warn("progress", "Deaths not read", error);
    return episodes;
  }
}

/** Tells the episodes that have a text, and those that have a text or a note. */
async function knownEpisodes(io: Io, gameId: string, characterId: string): Promise<Record<"hasText" | "isKnown", (id: string) => boolean>> {
  const { episodes } = await loadChronicle(io, gameId, characterId);
  const notes = await loadNotes(io, gameId, characterId);
  const hasText = (id: string) => id in episodes;
  return { hasText, isKnown: (id) => hasText(id) || Boolean(notes[id]?.trim()) };
}

/**
 * `language`: of the game texts in the progress items and, for some games, the dialogue and
 * the journal (ids and keys make the hashes).
 */
export async function loadView(
  io: Io,
  game: GameModule,
  characterId: string,
  language: Language = FALLBACK_LANGUAGE,
): Promise<ChronicleView> {
  const data = await game.loadCharacter(io, characterId, language);
  const { isKnown, hasText } = await knownEpisodes(io, game.id, characterId);
  const withJournal = await withJournals(io, game, characterId, buildEpisodes(data, isKnown, hasText), language);
  const withFacts = await withProgress(io, game, characterId, withJournal, language);
  const sources = await withDeaths(io, game, characterId, withFacts);
  // Read last: the player may type a note or restore a text while the saves are being read.
  const chronicle = await loadChronicle(io, game.id, characterId);
  const notes = await loadNotes(io, game.id, characterId);
  const todos = await loadTodos(io, game.id, characterId);
  const dismissed = await loadDismissed(io, game.id, characterId);
  const episodes: EpisodeView[] = [];
  for (const ep of sources) {
    const text = chronicle.episodes[ep.id];
    // Without its material the hash would be wrong, and the text would look outdated.
    episodes.push(
      ep.isUnreadable && text
        ? withText({ ...ep, sourceHash: text.sourceHash, isMaterialNew: false }, text)
        : await withHashes(ep, text, notes[ep.id]),
    );
  }
  const ids = new Set(sources.map((e) => e.id));
  return {
    character: data.character,
    episodes,
    chronicle,
    notes,
    todos,
    dismissed,
    orphanNotes: Object.entries(notes).filter(([id, note]) => !ids.has(id) && note.trim() !== ""),
    isStatusOutdated: await isStatusOutdated(episodes, chronicle.status),
  };
}

/** The episode once its note changed: the note is part of its material, as in `loadView`. */
export async function withEpisodeNote(ep: EpisodeView, note: string): Promise<EpisodeView> {
  if (ep.isUnreadable && ep.text) return ep;
  return withHashes(ep, ep.text, note);
}

/** The view with another version of the stored texts (after a restore or a correction). */
export function withChronicle(view: ChronicleView, chronicle: Chronicle): ChronicleView {
  return {
    ...view,
    chronicle,
    episodes: view.episodes.map((ep) => withText(ep, chronicle.episodes[ep.id])),
  };
}

/** Puts an earlier text of an episode back in place and saves the chronicle. */
export async function restoreEpisodeVersion(
  io: Io,
  gameId: string,
  characterId: string,
  episode: Pick<EpisodeView, "id" | "sourceHash" | "deathsNew" | "text">,
  index: number,
): Promise<Chronicle> {
  const { id, sourceHash, deathsNew, text } = episode;
  // Those of the current text too: one whose name cannot be read for now is not a new one later.
  const deaths = [...new Set([...(text?.deaths ?? []), ...(deathsNew ?? []).map((d) => d.id)])];
  const chronicle = restoreVersion(await loadChronicle(io, gameId, characterId), id, index, sourceHash, deaths);
  await saveChronicle(io, gameId, characterId, chronicle);
  return chronicle;
}

/**
 * Saves the player's text of an episode; null when it says what the episode already did.
 * The texts told from it are rewritten by an update (`isCorrectionOnly`).
 */
export async function correctEpisode(
  io: Io,
  gameId: string,
  characterId: string,
  episodeId: string,
  draft: CorrectionDraft,
): Promise<Chronicle | null> {
  const chronicle = await loadChronicle(io, gameId, characterId);
  const corrected = withCorrection(chronicle, episodeId, draft);
  if (corrected === chronicle) return null;
  await saveChronicle(io, gameId, characterId, corrected);
  return corrected;
}

function toPrior(view: EpisodeView, notes: Notes): PriorEpisode | null {
  if (!view.text) return null;
  return {
    number: view.number,
    title: view.text.title,
    summary: view.text.summary,
    note: notes[view.id],
    isCorrected: view.text.correction !== undefined,
  };
}

function toPriorChapter(number: number, episodes: EpisodeView[], chronicle: Chronicle): PriorChapter | null {
  const text = chronicle.chapters?.[number];
  if (!text) return null;
  return { number, firstEpisode: episodes[0].number, lastEpisode: episodes[episodes.length - 1].number, ...pickText(text) };
}

const pickText = ({ title, summary }: EpisodeText): EpisodeText => ({ title, summary });

/**
 * The story told before the episode at `index` (all of them when `index` is the count):
 * the summary of each chapter before the current one, or its episodes when it has none
 * yet, then the episodes of the current chapter.
 */
function priorStory(episodes: EpisodeView[], index: number, chronicle: Chronicle, notes: Notes): PriorStory {
  const story: PriorStory = { chapters: [], episodes: [] };
  const current = chapterOf(episodes[Math.min(index, episodes.length - 1)]?.number ?? 1);
  for (const group of groupChapters(episodes.slice(0, index))) {
    const summary = group.number < current ? toPriorChapter(group.number, group.episodes, chronicle) : null;
    if (summary) story.chapters.push(summary);
    else story.episodes.push(...group.episodes.map((e) => toPrior(e, notes)).filter((p): p is PriorEpisode => p !== null));
  }
  return story;
}

/** Thrown by updateChronicle when stopped; the previous chronicle has been restored. */
export class UpdateCancelled extends AppError {
  constructor() {
    super({ code: "updateCancelled" });
    this.name = "UpdateCancelled";
  }
}

export interface UpdateOptions {
  full: boolean;
  /** The service and model that write the texts. */
  writer: Writer;
  /** Language the texts are written in. */
  language: Language;
  /** Only copies the new saves: a model on this PC leaves its power to the running game. */
  isBackupOnly?: boolean;
  /**
   * After a correction: copies nothing and writes no episode, only what is told from the
   * corrected ones, the summaries their chapters already had and the status.
   */
  isCorrectionOnly?: boolean;
  onProgress: (p: Progress) => void;
  /** Aborting stops the text being written and restores the chronicle as it was. */
  signal?: AbortSignal;
}

/**
 * Backs up new files, then writes every missing or outdated episode (all of them when
 * `full`), in order, and finally the "where am I" status. Saves after each step. Episodes
 * whose material could not be read, and the player's own texts with nothing new to tell, are
 * left as they are, even when `full`, which forgets the threads removed from "Statut".
 */
export async function updateChronicle(
  io: Io,
  game: GameModule,
  characterId: string,
  options: UpdateOptions,
): Promise<ChronicleView> {
  const startedAt = Date.now();
  let backup: BackupReport | undefined;
  if (!options.isCorrectionOnly) {
    options.onProgress({ step: "backup" });
    backup = await game.backup(io, characterId);
  }
  if (backup && options.isBackupOnly) {
    const view = await loadView(io, game, characterId, options.language);
    options.onProgress({ step: "postponed", backup });
    return view;
  }
  const snapshot = await loadChronicle(io, game.id, characterId);
  let report: { written: number; wroteStatus: boolean };
  try {
    report = await writeChronicle(io, game, characterId, options);
  } catch (error) {
    if (!options.signal?.aborted) throw error;
    await saveChronicle(io, game.id, characterId, snapshot);
    throw new UpdateCancelled();
  }
  // Everything is written: from here on, Stop has nothing left to undo.
  const view = await loadView(io, game, characterId, options.language);
  options.onProgress({ step: "done", ...report, durationMs: Date.now() - startedAt, backup });
  return view;
}

async function writeChronicle(
  io: Io,
  game: GameModule,
  characterId: string,
  options: UpdateOptions,
): Promise<{ written: number; wroteStatus: boolean }> {
  const { signal, language, writer } = options;
  const view = await loadView(io, game, characterId, language);
  const { chronicle, notes, character } = view;
  const total = view.episodes.length;
  let written = 0;
  const writtenChapters = new Set<number>();
  // A session too long for a server's model is summed up in parts rather than truncated.
  const maxTranscriptChars = isServer(writer) ? Infinity : undefined;
  const writeText = (task: Omit<WritingTask, "systemPrompt" | "digestPrompt">) =>
    writeTask(
      io,
      writer,
      {
        ...task,
        systemPrompt: systemPrompt(language, game.readProgress !== undefined),
        digestPrompt: (text, number, count) =>
          digestPrompt(game.name, character, { text, number, total: count }, language),
      },
      signal,
    );

  /** Writes the summary of every complete chapter before `chapter` that needs one. */
  const writeChaptersBefore = async (chapter: number) => {
    for (const group of groupChapters(view.episodes)) {
      if (group.number >= chapter || !group.isComplete || writtenChapters.has(group.number)) continue;
      if (group.episodes.some(isWaiting)) continue;
      const key = String(group.number);
      const isCorrected = chronicle.chapters?.[key] && group.episodes.some((e) => e.text?.correction);
      if (options.isCorrectionOnly && !isCorrected) continue;
      const hash = await chapterHash(group.episodes);
      if (!options.full && chronicle.chapters?.[key]?.sourceHash === hash) continue;
      signal?.throwIfAborted();
      options.onProgress({ step: "chapter", number: group.number });
      const episodes = group.episodes.map((e) => toPrior(e, notes)).filter((p): p is PriorEpisode => p !== null);
      const earlier = priorStory(view.episodes, view.episodes.indexOf(group.episodes[0]), chronicle, notes).chapters;
      const text = (await writeText({
        jsonSchema: CHAPTER_SCHEMA,
        prior: { chapters: earlier, episodes: [] },
        material: chapterMaterial(episodes),
        prompt: ({ chapters }, digest) =>
          chapterPrompt(game.name, character, { number: group.number, episodes }, chapters, language, digest),
      })) as EpisodeText;
      signal?.throwIfAborted();
      chronicle.chapters = {
        ...chronicle.chapters,
        [key]: { ...pickText(text), sourceHash: hash, generatedAt: new Date().toISOString(), language, model: writer.model },
      };
      writtenChapters.add(group.number);
      await saveChronicle(io, game.id, characterId, chronicle);
    }
  };

  for (let i = 0; i < total; i++) {
    const ep = view.episodes[i];
    if (options.isCorrectionOnly) break;
    if (ep.isUnreadable || isKeptCorrection(ep) || (!options.full && !ep.isOutdated)) continue;
    // Earlier chapters first: their summaries are this episode's context.
    await writeChaptersBefore(chapterOf(ep.number));
    signal?.throwIfAborted();
    options.onProgress({ step: "episode", number: ep.number, total, title: ep.text?.title });
    const correction = ep.text?.correction;
    const text = (await writeText({
      jsonSchema: EPISODE_SCHEMA,
      prior: priorStory(view.episodes, i, chronicle, notes),
      material: episodeMaterial(ep),
      prompt: (prior, digest) =>
        episodePrompt(game.name, character, ep, prior, notes[ep.id], language, { digest, maxTranscriptChars, correction }),
    })) as EpisodeText;
    signal?.throwIfAborted();
    const stored: StoredEpisode = {
      ...pickText(text),
      sourceHash: ep.sourceHash,
      generatedAt: new Date().toISOString(),
      language,
      model: writer.model,
      promptVersion: PROMPT_VERSION,
      ...(correction ? { correction } : {}),
      ...recordedDeaths(ep.deathsNew),
    };
    const history = withPreviousVersion(chronicle.history?.[ep.id], chronicle.episodes[ep.id], stored);
    if (history) chronicle.history = { ...chronicle.history, [ep.id]: history };
    chronicle.episodes[ep.id] = stored;
    view.episodes[i] = withText(ep, stored);
    await saveChronicle(io, game.id, characterId, chronicle);
    written++;
  }
  // Every complete chapter, also when none of the episodes after it changed.
  await writeChaptersBefore(chapterOf(total));

  const hash = await statusHash(view.episodes);
  const isStatusHeld = view.episodes[total - 1]?.isUnreadable === true;
  const wroteStatus =
    total > 0 &&
    !isStatusHeld &&
    (options.full || written > 0 || (await isStatusOutdated(view.episodes, chronicle.status)));
  if (wroteStatus) {
    signal?.throwIfAborted();
    options.onProgress({ step: "status" });
    const last = view.episodes[total - 1];
    // Read now: the player may have removed some since the update started.
    const removed = options.full ? [] : await settledDismissed(io, game.id, characterId);
    const dismissed = dismissedThreads(removed);
    const status = (await writeText({
      jsonSchema: STATUS_SCHEMA,
      prior: priorStory(view.episodes, total, chronicle, notes),
      material: statusMaterial(last),
      prompt: (story, digest) => statusPrompt(game.name, character, story, last, language, { digest, maxTranscriptChars, dismissed }),
    })) as StatusText;
    signal?.throwIfAborted();
    const writtenAt = new Date();
    // The model sometimes gives more than asked; the cap is a product rule.
    const openThreads = keepThreads(status.openThreads, removed, last, maxOpenThreads(last));
    chronicle.status = {
      whereNow: status.whereNow,
      openThreads,
      sourceHash: hash,
      generatedAt: writtenAt.toISOString(),
      language,
      ...recordedDeaths(deadSpeakers(last)),
    };
    await saveChronicle(io, game.id, characterId, chronicle);
    signal?.throwIfAborted();
    // The very last write: Stop puts the chronicle back, not this list. A full update empties it.
    await changeDismissed(io, game.id, characterId, (list) =>
      options.full ? [] : restoreThreads(list, openThreads, last, writtenAt),
    );
  }
  return { written, wroteStatus };
}
