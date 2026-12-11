import { useState } from "react";
import type { ChapterGroup } from "../core/chapters";
import type { EpisodeView } from "../core/chronicle";
import type { StoredChapter } from "../core/store";
import { CollapsibleHeading } from "./CollapsibleHeading";
import { useI18n } from "./i18n/context";
import type { EpisodeChoice } from "./useTodos";

interface Props {
  /** Oldest first, as `groupChapters` returns them; listed newest first like the page. */
  chapters: ChapterGroup<EpisodeView>[];
  chapterTexts: Record<number, StoredChapter> | undefined;
  episodes: EpisodeChoice[];
  onGoToChapter: (number: number) => void;
  onGoToEpisode: (number: number) => void;
}

/**
 * "Sommaire": every chapter and episode, newest first, each a link that opens it and moves
 * the focus to its heading. Open by default; the user can collapse it.
 */
export function TableOfContents({ chapters, chapterTexts, episodes, onGoToChapter, onGoToEpisode }: Props) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(true);

  const episodeItems = (numbers: number[]) =>
    [...numbers].reverse().map((number) => {
      const title = episodes.find((ep) => ep.number === number)?.title ?? t.chronicle.untitledInline;
      return (
        <li key={number}>
          <button className="link" onClick={() => onGoToEpisode(number)}>
            {t.todos.episodeOption(number, title)}
          </button>
        </li>
      );
    });

  return (
    <nav className="card toc" aria-labelledby="toc-title">
      <CollapsibleHeading level={2} id="toc-title" isOpen={isOpen} onToggle={() => setIsOpen(!isOpen)} panelId="toc-content">
        {t.toc.title}
      </CollapsibleHeading>
      <div id="toc-content" hidden={!isOpen}>
        {episodes.length === 0 ? (
          <p className="muted">{t.toc.empty}</p>
        ) : chapters.length > 1 ? (
          <ul className="toc-list">
            {[...chapters].reverse().map((chapter) => {
              const title = chapterTexts?.[chapter.number]?.title;
              return (
                <li key={chapter.number}>
                  <button className="link toc-chapter" onClick={() => onGoToChapter(chapter.number)}>
                    {title ? t.chapters.titled(chapter.number, title) : t.chapters.number(chapter.number)}
                  </button>
                  <ul className="toc-list">{episodeItems(chapter.episodes.map((ep) => ep.number))}</ul>
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="toc-list">{episodeItems(episodes.map((ep) => ep.number))}</ul>
        )}
      </div>
    </nav>
  );
}
