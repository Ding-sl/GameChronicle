import { describe, expect, it } from "vitest";
import type { ChronicleView, EpisodeView } from "../src/core/chronicle";
import { MESSAGES } from "../src/ui/i18n";
import { chronicleMarkdown, exportFileName } from "../src/ui/exportMarkdown";

const HOUR = 3_600_000;

const episode = (number: number, title?: string): EpisodeView => ({
  id: `S${number}`,
  number,
  saves: [],
  startRealMs: number * 24 * HOUR,
  endRealMs: number * 24 * HOUR + HOUR,
  playtimeStartSec: (number - 1) * 3600,
  playtimeEndSec: number * 3600,
  levelStart: number,
  levelEnd: number,
  locations: number === 1 ? [] : ["Riverwood"],
  entries: [],
  text: title
    ? { title, summary: `Summary ${number}.`, sourceHash: "h", generatedAt: "2026-12-09T20:00:00.000Z", language: "fr" }
    : undefined,
  isOutdated: !title,
  isMaterialNew: !title,
  sourceHash: "h",
});

const view = (episodes: EpisodeView[], extra: Partial<ChronicleView> = {}): ChronicleView => ({
  character: { id: "0A1B2C3D", name: "Brynja", level: 3, lastPlayedMs: 0, saveCount: 2 },
  episodes,
  chronicle: { episodes: {}, status: { whereNow: "Tu es à Rivebois.", openThreads: ["Voir Gerdur"], sourceHash: "s", generatedAt: "x" } },
  notes: { S2: "Gerdur est la sœur de Ralof.\nÀ vérifier." },
  todos: [],
  dismissed: [],
  orphanNotes: [],
  isStatusOutdated: false,
  ...extra,
});

describe("chronicleMarkdown", () => {
  it("leaves out the threads removed from the status", () => {
    const dismissed = [{ text: "Voir Gerdur", dismissedAt: "2026-12-19T10:00:00.000Z" }];
    expect(chronicleMarkdown(view([], { dismissed }), "Skyrim", MESSAGES.fr, "fr")).not.toContain("Voir Gerdur");
  });

  it("writes the status, then the episodes oldest first with the player's notes quoted", () => {
    const md = chronicleMarkdown(view([episode(1, "Le début"), episode(2, "Rivebois"), episode(3)]), "Skyrim", MESSAGES.fr, "fr");
    expect(md).toMatch(/^# Brynja — chronique \(Skyrim\)\n/);
    expect(md).toContain("## Statut\n\nTu es à Rivebois.\n\n- Voir Gerdur");
    expect(md.indexOf("### Épisode 1 : Le début")).toBeLessThan(md.indexOf("### Épisode 2 : Rivebois"));
    expect(md).toContain("> **Ta note :** Gerdur est la sœur de Ralof.\n> À vérifier.");
    expect(md).toContain("### Épisode 3 : à rédiger");
    expect(md).toContain("Riverwood");
    expect(md.endsWith("\n")).toBe(true);
  });

  it("gives the level at the end of an episode when the one at its start is not known", () => {
    const { levelStart, ...unknownStart } = { ...episode(1, "Le début"), levelEnd: 12 };
    const { levelEnd, ...unknown } = unknownStart;
    const levelLine = (ep: EpisodeView) => /niveau.*?(?=[·_])/.exec(chronicleMarkdown(view([ep]), "Skyrim", MESSAGES.fr, "fr"))?.[0].trim();
    expect(levelLine({ ...unknownStart, levelStart })).toBe("niveau 1 → 12");
    expect(levelLine(unknownStart)).toBe(`niveau ${levelEnd}`);
    expect(levelLine(unknown)).toBeUndefined();
  });

  it("puts the episodes under their chapters once there are two", () => {
    const episodes = Array.from({ length: 11 }, (_, i) => episode(i + 1, `E${i + 1}`));
    const chronicle = {
      episodes: {},
      chapters: { 1: { title: "Les débuts", summary: "Résumé du chapitre.", sourceHash: "c", generatedAt: "x" } },
    };
    const md = chronicleMarkdown(view(episodes, { chronicle }), "Skyrim", MESSAGES.fr, "fr");
    expect(md).toContain("## Chapitre 1 : Les débuts\n\n_épisodes 1 à 10_\n\nRésumé du chapitre.");
    expect(md).toContain("## Chapitre 2\n\n_épisode 11_");
    expect(md).not.toContain("## Statut");
  });

  it("offers the character's name as file name", () => {
    expect(exportFileName("Brynja")).toBe("Brynja.md");
    expect(exportFileName("  ")).toBe("chronicle.md");
  });
});
