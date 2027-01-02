import { describe, expect, it } from "vitest";
import { hasJourney, journeyOf } from "../src/core/journey";
import { episodePrompt } from "../src/core/prompts";
import { buildEpisodes, episodePlaytimeSec, type EpisodeSource } from "../src/core/timeline";
import type { CharacterData, SaveInfo } from "../src/core/types";
import { formatDuration } from "../src/ui/i18n";
import { en } from "../src/ui/i18n/en";

const HOUR = 3600;
const T0 = new Date(2026, 11, 9, 16, 0).getTime();

/** One save per session, made some hours after `T0`. */
const save = (hours: number, info: Partial<SaveInfo>): SaveInfo => ({ file: `S${hours}`, realTimeMs: T0 + hours * HOUR * 1000, ...info });
const CHARACTER = { id: "0A1B2C3D", name: "Brynja", lastPlayedMs: 0, saveCount: 1 };
const dataOf = (saves: SaveInfo[]): CharacterData => ({
  character: CHARACTER,
  saves,
  historyBySave: new Map(saves.map((s) => [s.file, [{ key: s.file, gameTime: 1, gameDateLabel: "", lines: [] }]])),
});
const episodesOf = (saves: SaveInfo[]) => buildEpisodes(dataOf(saves));
const promptOf = (ep: EpisodeSource) => episodePrompt("Example", CHARACTER, ep, { chapters: [], episodes: [] }, undefined, "en");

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
    const episodes = episodesOf([save(0, { playtimeSec: HOUR }), save(24, {}), save(48, { playtimeSec: 3 * HOUR }), save(72, { playtimeSec: 5 * HOUR })]);
    // The third one took part of the two hours after the first save: how much is not known.
    expect(episodes.map(episodePlaytimeSec)).toEqual([HOUR, undefined, undefined, 2 * HOUR]);
    expect(journeyOf(episodes)).toMatchObject({ playtimeSec: 3 * HOUR, unknownPlaytimeCount: 2, hasLevels: false, places: [] });
    expect(journeyOf(episodes).level).toBeUndefined();
  });

  it("does not take an estimate for the game's counter, at either end of an episode", () => {
    const episodes = episodesOf([
      save(0, { playtimeSec: HOUR }),
      save(24, { playtimeSec: 2 * HOUR, isPlaytimeEstimated: true }),
      save(48, { playtimeSec: 3 * HOUR, isPlaytimeEstimated: true }),
      save(49, { playtimeSec: 4 * HOUR }),
      save(72, { playtimeSec: 5 * HOUR }),
    ]);
    expect(episodes.map((ep) => [ep.saves.length, episodePlaytimeSec(ep)])).toEqual([[1, HOUR], [1, undefined], [2, undefined], [1, HOUR]]);
    expect(journeyOf(episodes)).toMatchObject({ playtimeSec: 2 * HOUR, unknownPlaytimeCount: 2 });
  });

  it("leaves out the first episode when the counter had run in a game before it", () => {
    const episodes = buildEpisodes({ ...dataOf([save(0, { playtimeSec: 40 * HOUR }), save(24, { playtimeSec: 42 * HOUR })]), isPlaytimeStartUnknown: true });
    expect(episodes.map(episodePlaytimeSec)).toEqual([undefined, 2 * HOUR]);
  });

  it("changes nothing but the duration: not the sessions, nor the rest of what the texts are written from", () => {
    const saves = [save(0, { playtimeSec: HOUR }), save(1, { playtimeSec: 2 * HOUR }), save(24, { playtimeSec: 3 * HOUR })];
    const counted = episodesOf(saves);
    const estimated = buildEpisodes({ ...dataOf(saves.map((s) => ({ ...s, isPlaytimeEstimated: true }))), isPlaytimeStartUnknown: true });
    expect(estimated.map(({ isPlaytimeUnknown, saves: own, ...ep }) => [isPlaytimeUnknown, own.map((s) => s.file), ep])).toEqual(
      counted.map(({ saves: own, ...ep }) => [true, own.map((s) => s.file), ep]),
    );
    expect(counted.map((ep) => / about .* of play/.exec(promptOf(ep))?.[0])).toEqual([" about 2 h 00 of play", " about 1 h 00 of play"]);
    expect(estimated.map(promptOf)).toEqual(counted.map((ep) => promptOf(ep).replace(/, about .* of play/, "")));
  });

  it("leaves out the total when no duration is known, and gives the level after a new game began", () => {
    const journey = journeyOf(episodesOf([save(0, { level: 30, gameClockSec: 1000 }), save(24, { level: 2, gameClockSec: 5000 })]));
    expect("playtimeSec" in journey).toBe(false);
    expect(journey).toMatchObject({ unknownPlaytimeCount: 2, level: 2 });
  });

  it("is there as soon as one episode has a playtime, a level or a place", () => {
    const nothing = save(0, { gameClockSec: 1000 });
    expect([hasJourney([]), hasJourney(episodesOf([nothing, save(24, { gameClockSec: 5000 })]))]).toEqual([false, false]);
    for (const info of [{ gameClockSec: 5000, level: 2 }, { gameClockSec: 5000, location: "Harbour" }, { playtimeSec: HOUR }]) {
      expect(hasJourney(episodesOf([nothing, save(24, info)]))).toBe(true);
    }
  });

  it("starts at the first date told, even one worked out from a later save", () => {
    const dated = { ...save(0, { gameClockSec: HOUR }), file: "S24-dated" };
    expect(journeyOf(episodesOf([dated, save(24, { playtimeSec: 2 * HOUR })]))).toMatchObject({ startMs: T0, endMs: T0 + 24 * HOUR * 1000 });
  });
});

describe("formatDuration", () => {
  it("never gives sixty minutes", () => {
    expect([3590, 7190, 5400, 40].map((sec) => formatDuration(sec, en))).toEqual(["1 h 00 min", "2 h 00 min", "1 h 30 min", "1 min"]);
  });
});
