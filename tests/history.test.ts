import { describe, expect, it } from "vitest";
import { MAX_PREVIOUS_VERSIONS, restoreVersion, withPreviousVersion, type EpisodeVersion } from "../src/core/history";
import type { Chronicle, StoredEpisode } from "../src/core/store";

const stored = (title: string, at = "2026-12-09T20:00:00.000Z"): StoredEpisode => ({
  title,
  summary: `${title}…`,
  sourceHash: "h-old",
  generatedAt: at,
  language: "fr",
  model: "sonnet",
});

describe("withPreviousVersion", () => {
  it("keeps the replaced text first, without its hash", () => {
    const history = withPreviousVersion(undefined, stored("v1"), { title: "v2", summary: "v2…" });
    expect(history).toEqual([
      { title: "v1", summary: "v1…", generatedAt: "2026-12-09T20:00:00.000Z", language: "fr", model: "sonnet" },
    ]);
  });

  it("skips a missing text and a rewrite that says the same thing", () => {
    expect(withPreviousVersion(undefined, undefined, { title: "v1", summary: "v1…" })).toBeUndefined();
    const history: EpisodeVersion[] = [{ title: "v0", summary: "v0…", generatedAt: "x" }];
    expect(withPreviousVersion(history, stored("v1"), { title: "v1", summary: "v1…" })).toBe(history);
  });

  it(`keeps at most ${MAX_PREVIOUS_VERSIONS} versions`, () => {
    let history: EpisodeVersion[] | undefined;
    for (let i = 0; i < 8; i++) history = withPreviousVersion(history, stored(`v${i}`), { title: `v${i + 1}`, summary: "" });
    expect(history?.map((v) => v.title)).toEqual(["v7", "v6", "v5", "v4", "v3"]);
  });
});

describe("restoreVersion", () => {
  const chronicle: Chronicle = {
    episodes: { A: stored("v3", "2026-12-10T10:00:00.000Z") },
    history: { A: [stored("v2"), stored("v1")] },
  };

  it("puts the version back with the current hash and keeps the replaced text", () => {
    const next = restoreVersion(chronicle, "A", 1, "h-now");
    expect(next.episodes.A).toMatchObject({ title: "v1", sourceHash: "h-now" });
    expect(next.history?.A.map((v) => v.title)).toEqual(["v3", "v2"]);
    // Pure: the chronicle given is left as it was.
    expect(chronicle.episodes.A.title).toBe("v3");
  });

  it("refuses a version that does not exist", () => {
    expect(() => restoreVersion(chronicle, "A", 5, "h")).toThrow();
  });
});
