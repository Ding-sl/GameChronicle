/**
 * Chapters: episodes grouped by ten (1 to 10, 11 to 20…). A chapter is complete once an
 * episode after it exists, since its last episode can no longer grow; a complete chapter
 * gets a title and a short summary, which stand for its episodes in later prompts.
 */
export const CHAPTER_SIZE = 10;

export const chapterOf = (episodeNumber: number) => Math.ceil(episodeNumber / CHAPTER_SIZE);

export interface ChapterGroup<T> {
  number: number;
  /** Its episodes, oldest first. */
  episodes: T[];
  isComplete: boolean;
}

/** Episodes (numbered from 1, oldest first) grouped into their chapters, oldest first. */
export function groupChapters<T extends { number: number }>(episodes: T[]): ChapterGroup<T>[] {
  const groups: ChapterGroup<T>[] = [];
  const last = episodes[episodes.length - 1]?.number ?? 0;
  for (const episode of episodes) {
    const number = chapterOf(episode.number);
    let group = groups[groups.length - 1];
    if (group?.number !== number) {
      group = { number, episodes: [], isComplete: last > number * CHAPTER_SIZE };
      groups.push(group);
    }
    group.episodes.push(episode);
  }
  return groups;
}
