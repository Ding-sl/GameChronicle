import { describe, expect, it } from "vitest";
import { chapterOf, groupChapters } from "../src/core/chapters";

const episodes = (count: number) => Array.from({ length: count }, (_, i) => ({ number: i + 1 }));

describe("chapters", () => {
  it("groups episodes by ten", () => {
    expect([1, 10, 11, 20, 21].map(chapterOf)).toEqual([1, 1, 2, 2, 3]);
    expect(groupChapters(episodes(23)).map((g) => [g.number, g.episodes.length])).toEqual([
      [1, 10],
      [2, 10],
      [3, 3],
    ]);
  });

  it("completes a chapter only once an episode follows it", () => {
    expect(groupChapters(episodes(10)).map((g) => g.isComplete)).toEqual([false]);
    expect(groupChapters(episodes(11)).map((g) => g.isComplete)).toEqual([true, false]);
    expect(groupChapters([])).toEqual([]);
  });
});
