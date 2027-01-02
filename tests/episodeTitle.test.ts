import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EpisodeView } from "../src/core/chronicle";
import { LANGUAGES, type Language } from "../src/core/language";
import { EpisodeTitle } from "../src/ui/EpisodeTitle";
import { MESSAGES } from "../src/ui/i18n";
import { I18nProvider } from "../src/ui/i18n/context";
import { JourneySection } from "../src/ui/JourneySection";
import { TableOfContents } from "../src/ui/TableOfContents";

const TITLE = "Die Asche der Mühle";
const written = { id: "S1", number: 1, title: TITLE, language: "ru" as const };
const htmlOf = (element: ReactElement, language: Language = "en") =>
  renderToStaticMarkup(createElement(I18nProvider, { language, children: element }));

describe("titles in links", () => {
  it("are read out in the language they were written in, the rest in that of the interface", () => {
    for (const language of LANGUAGES) {
      const [before, after] = MESSAGES[language].todos.episodeOption(1, TITLE).split(TITLE);
      expect(htmlOf(createElement(EpisodeTitle, { number: 1, episode: written }), language)).toBe(`${before}<span lang="ru">${TITLE}</span>${after}`);
    }
  });

  it("have no language of their own while the text is to be written", () => {
    const { chronicle, todos } = MESSAGES.en;
    const html = htmlOf(createElement(EpisodeTitle, { number: 2, episode: undefined }));
    expect(html).not.toContain("lang=");
    expect(html.replace(/<\/?span>/g, "")).toBe(todos.episodeOption(2, chronicle.untitledInline));
  });

  it("say their language in the contents too, those of the chapters included", () => {
    const chapter = (number: number) => ({ number, episodes: [{ number: 1 } as EpisodeView], isComplete: true });
    const html = htmlOf(createElement(TableOfContents, {
      chapters: [chapter(1), chapter(2)],
      chapterTexts: { 1: { title: "Le pont", summary: "", language: "fr" } } as never,
      episodes: [written],
      onGoToChapter: () => {},
      onGoToEpisode: () => {},
    }));
    expect(html).toContain('<span lang="fr">Le pont</span>');
    expect(html.match(/<span lang="ru">/g)).toHaveLength(2);
  });
});

it("works the journey out only once it is open", () => {
  // Anything read from the episodes would fail.
  const episodes = new Proxy([] as EpisodeView[], { get: () => { throw new Error("read while closed"); } });
  const html = htmlOf(createElement(JourneySection, { episodes, choices: [], onGoToEpisode: () => {} }));
  expect(html).toContain('<div id="journey-content" hidden=""></div>');
});
