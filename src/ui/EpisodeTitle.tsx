import type { Language } from "../core/language";
import { useI18n } from "./i18n/context";
import type { EpisodeChoice } from "./useTodos";

interface TitledProps {
  /** The interface's text around a title, such as "Episode 3: …". */
  text: (title: string) => string;
  title: string;
  /** That of the title, when it is not the interface's. */
  language: Language | undefined;
}

/** Stands for the title in the interface's text; never in one. */
const MARK = "\0";

/** A generated title in a text of the interface, each read out in its own language. */
export function TitledText({ text, title, language }: TitledProps) {
  const [before, after] = text(MARK).split(MARK);
  return <>{before}<span lang={language}>{title}</span>{after}</>;
}

/** An episode's number and title, for a link to it; `episode` is absent when it is not known. */
export function EpisodeTitle({ number, episode }: { number: number; episode: EpisodeChoice | undefined }) {
  const { t } = useI18n();
  return (
    <TitledText
      text={(title) => t.todos.episodeOption(number, title)}
      title={episode?.title ?? t.chronicle.untitledInline}
      language={episode?.language}
    />
  );
}
