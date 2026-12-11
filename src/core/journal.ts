import type { EpisodeSource } from "./timeline";
import type { Quest } from "./types";

/** An active quest of the latest journal, placed in the episodes. */
export interface ActiveQuest {
  quest: Quest;
  /** First episode whose journal holds the quest. */
  sinceEpisode: number;
  /** Last episode during which the quest started, changed status or got new objectives. */
  lastChangeEpisode?: number;
}

/** Same status and same objectives, in the same order. */
export function isSameQuestState(a: Quest | undefined, b: Quest): boolean {
  return (
    a !== undefined &&
    a.status === b.status &&
    a.objectives.length === b.objectives.length &&
    a.objectives.every((o, i) => o === b.objectives[i])
  );
}

/**
 * Active quests at the end of the last episode, most recently advanced first; null when
 * that journal is unknown (game without journals, or the save could not be read).
 */
export function activeQuests(episodes: EpisodeSource[]): ActiveQuest[] | null {
  const last = episodes[episodes.length - 1];
  const journal = last?.journalEnd;
  if (!journal) return null;
  const quests = journal
    .filter((quest) => quest.status === "active")
    .map((quest) => {
      let sinceEpisode: number | undefined;
      let lastChangeEpisode: number | undefined;
      for (const ep of episodes) {
        const end = ep.journalEnd?.find((q) => q.id === quest.id);
        if (!end) continue;
        sinceEpisode ??= ep.number;
        const start = ep.journalStart?.find((q) => q.id === quest.id);
        if (ep.journalStart && !isSameQuestState(start, end)) lastChangeEpisode = ep.number;
      }
      // The last episode holds the quest, so sinceEpisode is always set.
      return { quest, sinceEpisode: sinceEpisode ?? last.number, lastChangeEpisode };
    });
  const recency = (q: ActiveQuest) => q.lastChangeEpisode ?? q.sinceEpisode;
  return quests.sort((a, b) => recency(b) - recency(a) || a.quest.name.localeCompare(b.quest.name));
}
