import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EpisodeView } from "../src/core/chronicle";
import { EpisodeCard } from "../src/ui/EpisodeCard";
import { I18nProvider } from "../src/ui/i18n/context";
import type { TodoControls } from "../src/ui/useTodos";

/** The line under the title of an episode. */
function metaOf(levels: Pick<EpisodeView, "levelStart" | "levelEnd">): string {
  const nothing = () => {};
  const episode: EpisodeView = {
    id: "S1",
    number: 1,
    saves: [],
    startRealMs: 0,
    endRealMs: 0,
    locations: [],
    entries: [],
    isOutdated: true,
    isMaterialNew: true,
    sourceHash: "h",
    ...levels,
  };
  const card = createElement(EpisodeCard, {
    episode,
    note: "",
    isLocked: false,
    onNoteChange: async () => {},
    todos: [],
    todoControls: {} as TodoControls,
    episodes: [],
    isOpen: false,
    onToggle: nothing,
    versions: [],
    onRestoreVersion: nothing,
    onCorrectionDraftChange: nothing,
    onCorrect: nothing,
  });
  const html = renderToStaticMarkup(createElement(I18nProvider, { language: "en", children: card }));
  return /<p class="muted meta">(.*?)<\/p>/.exec(html)![1];
}

describe("card of an episode", () => {
  it("gives the level at its end when the one at its start is not known", () => {
    expect(metaOf({ levelStart: 3, levelEnd: 5 })).toMatch(/ · level 3 → 5$/);
    expect(metaOf({ levelEnd: 5 })).toMatch(/ · level 5$/);
    expect(metaOf({})).not.toContain("level");
  });
});
