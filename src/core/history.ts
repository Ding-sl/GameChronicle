import type { Language } from "./language";
import { PROMPT_VERSION, type EpisodeText } from "./prompts";
import type { Chronicle, StoredEpisode } from "./store";

/** Previous texts kept per episode, newest first; older ones are dropped. */
export const MAX_PREVIOUS_VERSIONS = 5;

/** An earlier text of an episode, as it was written. */
export interface EpisodeVersion extends EpisodeText {
  generatedAt: string;
  language?: Language;
  /** Model that wrote it; absent on texts from before it was recorded, and on the player's. */
  model?: string;
  /** The player's correction it holds or was written from. */
  correction?: EpisodeText;
}

export function versionOf({ title, summary, generatedAt, language, model, correction }: StoredEpisode): EpisodeVersion {
  return { title, summary, generatedAt, language, model, ...(correction ? { correction } : {}) };
}

/** Whether a text is the player's own, word for word, rather than one written from it. */
export const isPlayerText = (text: EpisodeText & { correction?: EpisodeText }) =>
  text.correction !== undefined && isSameText(text, text.correction);

export const isSameText = (a: EpisodeText, b: EpisodeText) => a.title === b.title && a.summary === b.summary;

/**
 * History of an episode once `previous` is replaced by `next`: `previous` goes first,
 * unless it is missing or says exactly the same thing.
 */
export function withPreviousVersion(
  history: EpisodeVersion[] | undefined,
  previous: StoredEpisode | undefined,
  next: EpisodeText,
): EpisodeVersion[] | undefined {
  if (!previous || isSameText(previous, next)) return history;
  return [versionOf(previous), ...(history ?? [])].slice(0, MAX_PREVIOUS_VERSIONS);
}

/**
 * Puts back the version at `index` of an episode's history. The current text joins the
 * history in its place, so restoring can be undone. The restored text gets the episode's
 * current `sourceHash` and `deaths`: it stays until the episode's material changes. A version
 * from before the player's correction drops it.
 */
export function restoreVersion(
  chronicle: Chronicle,
  episodeId: string,
  index: number,
  sourceHash: string,
  deaths?: string[],
): Chronicle {
  const history = chronicle.history?.[episodeId] ?? [];
  const version = history[index];
  const current = chronicle.episodes[episodeId];
  if (!version || !current) throw new Error(`No version ${index} for episode ${episodeId}`);
  const rest = history.filter((_, i) => i !== index);
  // An episode that cannot be read gives the hash of its text, whatever version made it.
  const promptVersion = sourceHash === current.sourceHash ? current.promptVersion : PROMPT_VERSION;
  const restored: StoredEpisode = { ...version, sourceHash, promptVersion, ...(deaths?.length ? { deaths } : {}) };
  return {
    ...chronicle,
    episodes: { ...chronicle.episodes, [episodeId]: restored },
    history: { ...chronicle.history, [episodeId]: [versionOf(current), ...rest].slice(0, MAX_PREVIOUS_VERSIONS) },
  };
}

/** What a text was written from, its hash with the prompt version that made it, and its language. */
export type TextSource = Pick<StoredEpisode, "sourceHash" | "promptVersion" | "language">;

/** A text the player is correcting, with the source of the one they started from. */
export interface CorrectionDraft extends EpisodeText {
  source: TextSource;
}

/**
 * The chronicle with an episode's text corrected by the player; the same chronicle when the
 * text says what it already did. The replaced text joins the history. The hash stays that of
 * the text the player started from, even when an update has rewritten the episode meanwhile:
 * what was played since is missing from theirs, and still to be told.
 */
export function withCorrection(chronicle: Chronicle, episodeId: string, draft: CorrectionDraft, now = new Date()): Chronicle {
  const current = chronicle.episodes[episodeId];
  if (!current) throw new Error(`No text to correct for episode ${episodeId}`);
  const correction: EpisodeText = { title: draft.title.trim(), summary: draft.summary.trim() };
  if (!correction.title || !correction.summary) throw new Error("A corrected episode needs a title and a story");
  if (isSameText(current, correction)) return chronicle;
  const { sourceHash, promptVersion, language } = draft.source;
  const history = withPreviousVersion(chronicle.history?.[episodeId], current, correction);
  return {
    ...chronicle,
    episodes: {
      ...chronicle.episodes,
      [episodeId]: { ...correction, sourceHash, generatedAt: now.toISOString(), language, promptVersion, correction },
    },
    history: { ...chronicle.history, ...(history ? { [episodeId]: history } : {}) },
  };
}
