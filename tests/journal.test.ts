import { describe, expect, it } from "vitest";
import { activeQuests } from "../src/core/journal";
import { episodePrompt, maxOpenThreads, statusPrompt } from "../src/core/prompts";
import type { EpisodeSource } from "../src/core/timeline";
import type { Quest } from "../src/core/types";

const quest = (id: string, status: Quest["status"], objectives: string[] = []): Quest => ({
  id,
  name: `Quest ${id}`,
  status,
  objectives,
});

const episode = (number: number, journalStart?: Quest[], journalEnd?: Quest[]): EpisodeSource =>
  ({
    id: `E${number}`,
    number,
    saves: [{ file: `S${number}`, realTimeMs: 0, playtimeSec: 0, level: 1, location: "Riverwood" }],
    entries: [],
    locations: ["Riverwood"],
    journalStart,
    journalEnd,
  }) as unknown as EpisodeSource;

describe("activeQuests", () => {
  it("is null when the last journal is unknown", () => {
    expect(activeQuests([])).toBeNull();
    expect(activeQuests([episode(1, [], undefined)])).toBeNull();
  });

  it("keeps active quests, most recently advanced first, with the episodes that touched them", () => {
    const j1 = [quest("A", "active", ["a1"]), quest("B", "active", ["b1"])];
    const j2 = [quest("A", "active", ["a1"]), quest("B", "active", ["b2"]), quest("C", "completed")];
    const j3 = [quest("A", "active", ["a1"]), quest("B", "active", ["b2"]), quest("C", "completed"), quest("D", "active")];
    const quests = activeQuests([episode(1, [], j1), episode(2, j1, j2), episode(3, j2, j3)]);
    expect(quests?.map((q) => [q.quest.id, q.sinceEpisode, q.lastChangeEpisode])).toEqual([
      ["D", 3, 3],
      ["B", 1, 2],
      ["A", 1, 1],
    ]);
  });

  it("dates a quest from the first known journal when earlier ones are missing", () => {
    const j = [quest("A", "active")];
    const quests = activeQuests([episode(1, [], undefined), episode(2, undefined, j), episode(3, j, j)]);
    expect(quests?.map((q) => [q.sinceEpisode, q.lastChangeEpisode])).toEqual([[2, undefined]]);
  });
});

/** Nothing told before: the start of the playthrough. */
const NO_STORY = { chapters: [], episodes: [] };

describe("level in the episode prompt", () => {
  const character = { id: "0A1B2C3D", name: "Brynja", level: 12, lastPlayedMs: 0, saveCount: 2 };
  const promptAt = (levelStart?: number, levelEnd?: number) =>
    episodePrompt("Skyrim", character, { ...episode(2), levelStart, levelEnd }, NO_STORY, undefined, "fr");

  it("says how it changed, or the only one known", () => {
    expect(promptAt(9, 12)).toContain(", level 9 → 12.");
    expect(promptAt(12, 12)).toContain(", level 12.");
    // The session before may not say it.
    expect(promptAt(undefined, 12)).toContain(", level 12.");
    expect(promptAt(9, undefined)).not.toContain(", level");
  });
});

describe("episode prompt of the character creation", () => {
  const character = { id: "0A1B2C3D", name: "Brynja", level: 1, lastPlayedMs: 0, saveCount: 2 };
  const started = [quest("A", "active", ["a1"])];

  it("leaves out the quests mods start before any dialogue, and unnamed places", () => {
    const opening = { ...episode(1, [], started), locations: [] };
    const prompt = episodePrompt("Skyrim", character, opening, NO_STORY, undefined, "fr");
    expect(prompt).toContain("the character creation");
    expect(prompt).toContain("Save locations: none with a name.");
    expect(prompt).not.toContain("QUEST JOURNAL CHANGES");
  });

  it("keeps the quest changes of later episodes", () => {
    const prompt = episodePrompt("Skyrim", character, episode(2, [], started), NO_STORY, undefined, "fr");
    expect(prompt).not.toContain("the character creation");
    expect(prompt).toContain("- Started: Quest A — a1");
  });
});

describe("status prompt and the quest journal", () => {
  const character = { id: "0A1B2C3D", name: "Brynja", level: 3, location: "Riverwood", lastPlayedMs: 0, saveCount: 3 };

  it("asks only for leads outside the journal when it is known", () => {
    const last = episode(1, [], [quest("A", "active", ["a1"])]);
    const prompt = statusPrompt("Skyrim", character, NO_STORY, last, "en");
    expect(prompt).toContain("QUEST JOURNAL AT THE LAST SAVE");
    expect(prompt).toContain("do not list them");
    expect(prompt).toContain("at most 3 leads");
    expect(maxOpenThreads(last)).toBe(3);
  });

  it("keeps quests and leads together without a journal", () => {
    const last = episode(1);
    const prompt = statusPrompt("Skyrim", character, NO_STORY, last, "en");
    expect(prompt).not.toContain("QUEST JOURNAL");
    expect(prompt).toContain("at most 6 quests and leads");
    expect(maxOpenThreads(last)).toBe(6);
  });

  it("gives the place of the last save, and says nothing of it when there is none", () => {
    const withPlace = statusPrompt("Skyrim", character, NO_STORY, episode(1), "en");
    expect(withPlace).toContain("Location of the last save: Riverwood.");
    expect(withPlace).toContain("the location of the last save is authoritative");
    const without = statusPrompt("Skyrim", { ...character, location: undefined }, NO_STORY, episode(1), "en");
    expect(without).not.toContain("Location of the last save");
    expect(without).toContain("never mention saves or save points");
  });
});
