import type { ReactNode } from "react";
import type { ChapterGroup } from "../core/chapters";
import type { EpisodeView } from "../core/chronicle";
import { LEGACY_WRITING_LANGUAGE } from "../core/language";
import type { StoredChapter } from "../core/store";
import { CollapsibleHeading } from "./CollapsibleHeading";
import { Highlighted } from "./Highlighted";
import { useI18n } from "./i18n/context";

interface Props {
  chapter: ChapterGroup<EpisodeView>;
  /** Title and summary, once the chapter is complete and summed up. */
  text?: StoredChapter;
  isOpen: boolean;
  onToggle: () => void;
  /** Left out of a search that matches neither the chapter nor any of its episodes. */
  isHidden?: boolean;
  /** Words of the current search, marked in the title and the summary. */
  searchWords?: string[];
  /** Its episode cards, newest first. */
  children: ReactNode;
}

/**
 * A chapter of ten episodes. Collapsed, it keeps its heading, its range and its summary;
 * its episodes are hidden.
 */
export function ChapterSection({ chapter, text, isOpen, onToggle, isHidden = false, searchWords = [], children }: Props) {
  const { t } = useI18n();
  const headingId = `chapter-${chapter.number}`;
  const panelId = `${headingId}-content`;
  const first = chapter.episodes[0].number;
  const last = chapter.episodes[chapter.episodes.length - 1].number;
  const lang = text?.language ?? LEGACY_WRITING_LANGUAGE;

  return (
    <section className="chapter" aria-labelledby={headingId} hidden={isHidden}>
      {/* Focusable so the table of contents can bring keyboard users here. */}
      <CollapsibleHeading level={3} id={headingId} tabIndex={-1} isOpen={isOpen} onToggle={onToggle} panelId={panelId}>
        <span className="chapter-number">{t.chapters.number(chapter.number)}{text && <span className="sr-only"> :</span>}</span>
        {text && <span lang={lang}><Highlighted text={text.title} words={searchWords} /></span>}
      </CollapsibleHeading>
      <p className="muted meta">
        {t.chapters.range(first, last)}
        {!chapter.isComplete && ` · ${t.chapters.current}`}
      </p>
      {text ? (
        <p className="summary" lang={lang}><Highlighted text={text.summary} words={searchWords} /></p>
      ) : (
        chapter.isComplete && <p className="muted">{t.chapters.pending}</p>
      )}
      <div id={panelId} className="chapter-episodes" hidden={!isOpen}>
        {children}
      </div>
    </section>
  );
}
