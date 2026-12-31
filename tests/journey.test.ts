import { describe, expect, it } from "vitest";
import { episodePlaytimeSec, journeyOf } from "../src/core/journey";
import { buildEpisodes } from "../src/core/timeline";
import type { SaveInfo } from "../src/core/types";
import { formatDuration } from "../src/ui/i18n";
import { en } from "../src/ui/i18n/en";

const HOUR = 3600;
const T0 = new Date(2026, 11, 9, 16, 0).getTime();

/** One save per session, made some hours after `T0`. */
const save = (hours: number, info: Partial<SaveInfo>): SaveInfo => ({ file: `S${hours}`, realTimeMs: T0 + hours * HOUR * 1000, ...info });
const episodesOf = (saves: SaveInfo[]) =>
  buildEpisodes({
    character: { id: "0A1B2C3D", name: "Brynja", lastPlayedMs: 0, saveCount: saves.length },
    saves,
    historyBySave: new Map(saves.map((s) => [s.file, [{ key: s.file, gameTime: 1, gameDateLabel: "", lines: [] }]])),
  });

describe("journey", () => {
  it("adds up the durations and lists each place once, in the order they appear", () => {
    const journey = journeyOf(episodesOf([
      save(0, { playtimeSec: 2 * HOUR, level: 3, location: "Old Mill" }),
      save(24, { playtimeSec: 3 * HOUR, level: 5, location: "Harbour" }),
      save(48, { playtimeSec: 5 * HOUR, level: 6, location: "Old Mill" }),
    ]));
    expect(journey).toEqual({
      startMs: T0, // the first save, not two hours before
      endMs: T0 + 48 * HOUR * 1000,
      playtimeSec: 5 * HOUR,
      unknownPlaytimeCount: 0,
      hasLevels: true,
      level: 6,
      places: [{ name: "Old Mill", episodes: [1, 3] }, { name: "Harbour", episodes: [2] }],
    });
  });

  it("says how many durations are missing instead of guessing them", () => {
    const [first, second, third] = episodesOf([
      save(0, { playtimeSec: HOUR }), save(24, { playtimeSec: 2 * HOUR }), save(48, { playtimeSec: 3 * HOUR }),
    ]);
    const { playtimeStartSec: _start, playtimeEndSec: _end, ...unknown } = second;
    expect(episodePlaytimeSec(unknown)).toBeUndefined();
    expect(journeyOf([first, unknown, third])).toMatchObject({ playtimeSec: 2 * HOUR, unknownPlaytimeCount: 1, hasLevels: false, places: [] });
    expect(journeyOf([first, unknown, third])!.level).toBeUndefined();
  });

  it("leaves out the total when no duration is known, and gives the level after a new game began", () => {
    const journey = journeyOf(episodesOf([save(0, { level: 30, gameClockSec: 1000 }), save(24, { level: 2, gameClockSec: 5000 })]))!;
    expect("playtimeSec" in journey).toBe(false);
    expect(journey).toMatchObject({ unknownPlaytimeCount: 2, level: 2 });
  });

  it("is nothing when the saves give neither playtime, level nor place, or without an episode", () => {
    expect(journeyOf(episodesOf([save(0, { gameClockSec: 1000 }), save(24, { gameClockSec: 5000 })]))).toBeNull();
    expect(journeyOf([])).toBeNull();
  });
});

describe("formatDuration", () => {
  it("never gives sixty minutes", () => {
    expect([3590, 7190, 5400, 40].map((sec) => formatDuration(sec, en))).toEqual(["1 h 00 min", "2 h 00 min", "1 h 30 min", "1 min"]);
  });
});
