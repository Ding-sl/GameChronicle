import type { Language } from "./language";
import type { EpisodeText } from "./prompts";
import type { Chronicle, StoredEpisode } from "./store";

/** Previous texts kept per episode, newest first; older ones are dropped. */
export const MAX_PREVIOUS_VERSIONS = 5;

/** An earlier text of an episode, as it was written. */
export interface EpisodeVersion extends EpisodeText {
  generatedAt: string;
  language?: Language;
  /** Model that wrote it; absent on texts from before it was recorded. */
  model?: string;
}

function versionOf({ title, summary, generatedAt, language, model }: StoredEpisode): EpisodeVersion {
  return { title, summary, generatedAt, language, model };
}

const isSameText = (a: EpisodeText, b: EpisodeText) => a.title === b.title && a.summary === b.summary;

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
 * current `sourceHash`: it stays until the episode's material changes.
 */
export function restoreVersion(chronicle: Chronicle, episodeId: string, index: number, sourceHash: string): Chronicle {
  const history = chronicle.history?.[episodeId] ?? [];
  const version = history[index];
  const current = chronicle.episodes[episodeId];
  if (!version || !current) throw new Error(`No version ${index} for episode ${episodeId}`);
  const rest = history.filter((_, i) => i !== index);
  return {
    ...chronicle,
    episodes: { ...chronicle.episodes, [episodeId]: { ...version, sourceHash } },
    history: { ...chronicle.history, [episodeId]: [versionOf(current), ...rest].slice(0, MAX_PREVIOUS_VERSIONS) },
  };
}
