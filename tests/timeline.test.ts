import { describe, expect, it } from "vitest";
import { buildEpisodes, canonicalChain, splitSessions } from "../src/core/timeline";
import type { CharacterData, DialogueEntry, SaveInfo } from "../src/core/types";

const MIN = 60_000;
const T0 = new Date(2026, 11, 9, 16, 0).getTime();

function save(file: string, realMin: number, playMin: number, level = 1): SaveInfo {
  return { file, realTimeMs: T0 + realMin * MIN, playtimeSec: playMin * 60, level, location: file };
}

function entry(key: string, gameTime: number): DialogueEntry {
  return { key, gameTime, gameDateLabel: "", lines: [{ text: key, isPlayer: false }] };
}

describe("canonicalChain", () => {
  it("drops saves from an abandoned branch", () => {
    // B was played to 40 min, then the player reloaded A (20 min) and played on to C.
    const chain = canonicalChain([save("A", 0, 20), save("B", 20, 40), save("C", 60, 30)]);
    expect(chain.map((s) => s.file)).toEqual(["A", "C"]);
  });
});

describe("splitSessions", () => {
  it("cuts where real time runs far ahead of playtime", () => {
    const sessions = splitSessions([
      save("A", 0, 10),
      save("B", 30, 40), // continuous play
      save("C", 300, 50), // 4 h later, 10 min more playtime
    ]);
    expect(sessions.map((s) => s.map((x) => x.file))).toEqual([["A", "B"], ["C"]]);
  });
});

describe("buildEpisodes", () => {
  it("attributes each dialogue to the first session that contains it", () => {
    const saves = [save("A", 0, 30), save("B", 300, 60, 2), save("C", 310, 70, 3)];
    const data: CharacterData = {
      character: { id: "X", name: "X", level: 3, location: "", lastPlayedMs: 0, saveCount: 3 },
      saves,
      historyBySave: new Map([
        ["A", [entry("hello", 1)]],
        ["C", [entry("hello", 1), entry("quest", 2)]],
      ]),
    };
    const episodes = buildEpisodes(data);
    expect(episodes.map((e) => e.entries.map((x) => x.key))).toEqual([["hello"], ["quest"]]);
    expect(episodes[1]).toMatchObject({ number: 2, levelStart: 1, levelEnd: 3, playtimeStartSec: 1800 });
  });

  it("skips a session that is only a reload", () => {
    const saves = [save("A", 0, 30), save("B", 300, 30), save("C", 600, 45)];
    const data: CharacterData = {
      character: { id: "X", name: "X", level: 1, location: "", lastPlayedMs: 0, saveCount: 3 },
      saves,
      historyBySave: new Map(),
    };
    expect(buildEpisodes(data).map((e) => e.id)).toEqual(["A", "C"]);
  });

  it("lists each named place once and leaves out places without a name", () => {
    const saves = [{ ...save("A", 0, 10), location: undefined }, save("B", 5, 15), save("C", 10, 20)];
    saves[2].location = "B";
    const data: CharacterData = {
      character: { id: "X", name: "X", level: 1, lastPlayedMs: 0, saveCount: 3 },
      saves,
      historyBySave: new Map(),
    };
    expect(buildEpisodes(data)[0].locations).toEqual(["B"]);
  });

  it("works from an in-game clock for games without playtime, and gives no playtime", () => {
    const clockSave = (file: string, realMin: number, clockMin: number): SaveInfo => ({
      file,
      realTimeMs: T0 + realMin * MIN,
      gameClockSec: clockMin * 60,
    });
    const data: CharacterData = {
      character: { id: "X", name: "X", lastPlayedMs: 0, saveCount: 5 },
      saves: [
        clockSave("A", 0, 100),
        clockSave("B", 10, 300), // abandoned: the player reloaded A
        clockSave("C", 60, 101), // only a reload, nothing played since A
        clockSave("D", 300, 400),
        clockSave("E", 310, 420),
      ],
      historyBySave: new Map(),
    };
    const episodes = buildEpisodes(data);
    expect(episodes.map((e) => e.saves.map((s) => s.file))).toEqual([["A"], ["D", "E"]]);
    expect(episodes[1].startRealMs).toBe(T0 + 300 * MIN);
    expect(episodes[1].playtimeStartSec ?? episodes[1].playtimeEndSec).toBeUndefined();
  });
});

describe("unreadable saves", () => {
  const character = { id: "X", name: "X", lastPlayedMs: 0, saveCount: 0 };
  /** Two saves a session, five hours apart. */
  const saves = [save("A1", 0, 30), save("A2", 5, 35), save("B1", 300, 60), save("B2", 305, 65), save("C1", 600, 90), save("D1", 900, 120)];
  const flags = (changed: Record<string, Partial<SaveInfo>>) =>
    buildEpisodes({
      character,
      saves: saves.map((s) => ({ ...s, ...changed[s.file] })),
      historyBySave: new Map(),
    }).map((e) => [e.id, e.isUnreadable]);

  it("mark the episode that ends with one and the next, which is told against it", () => {
    expect(flags({ B2: { isDialogueUnreadable: true } })).toEqual([
      ["A1", undefined],
      ["B1", true],
      ["C1", true],
      ["D1", undefined],
    ]);
  });

  it("do no harm inside a session: the dialogue is in the later saves too", () => {
    expect(flags({ B1: { isDialogueUnreadable: true } }).every(([, isUnreadable]) => !isUnreadable)).toBe(true);
  });

  it("leave out a session too short to be told, unless it is known, and make the next one wait", () => {
    const short = save("B1", 300, 36);
    const episodes = (changed: Partial<SaveInfo>, isKnown?: (id: string) => boolean, entries: DialogueEntry[] = []) =>
      buildEpisodes(
        {
          character,
          saves: [...saves.slice(0, 2), { ...short, ...changed }, ...saves.slice(4)],
          historyBySave: new Map([["A2", []], ["B1", entries]]),
        },
        isKnown,
      ).map((e) => [e.id, e.number, e.isUnreadable]);
    const unreadable = { isDialogueUnreadable: true };
    const isNew = () => false;
    expect(episodes({}, isNew)).toEqual([["A1", 1, undefined], ["C1", 2, undefined], ["D1", 3, undefined]]);
    expect(episodes(unreadable, isNew)).toEqual([["A1", 1, undefined], ["C1", 2, true], ["D1", 3, undefined]]);
    // It may have a text, last as long as an episode, or have some dialogue.
    const kept = [["A1", 1, undefined], ["B1", 2, true], ["C1", 3, true], ["D1", 4, undefined]];
    expect(episodes(unreadable, (id) => id === "B1")).toEqual(kept);
    expect(episodes(unreadable)).toEqual(kept);
    expect(episodes({ ...unreadable, isPlaytimeEstimated: true }, isNew)).toEqual(kept);
    expect(episodes({ ...unreadable, playtimeSec: 40 * 60 }, isNew)).toEqual(kept);
    expect(episodes(unreadable, isNew, [entry("hello", 1)])).toEqual(kept);
  });

  it("keep a short session when the playtime before it is only estimated", () => {
    const withShort = (changed: Partial<SaveInfo>) =>
      buildEpisodes(
        {
          character,
          saves: [
            saves[0],
            { ...saves[1], ...changed },
            { ...save("B1", 300, 36), isDialogueUnreadable: true },
            ...saves.slice(4),
          ],
          historyBySave: new Map(),
        },
        () => false,
      ).map((e) => e.id);
    expect(withShort({})).toEqual(["A1", "C1", "D1"]);
    expect(withShort({ isPlaytimeEstimated: true })).toEqual(["A1", "B1", "C1", "D1"]);
  });

  it("make the next episode wait, even when another short session follows", () => {
    // Loaded from an older save, B2 does not have the dialogue of B1: it would be told in C1.
    const hello = entry("hello", 1);
    const historyBySave = new Map([["A2", []], ["B1", [hello]], ["B2", []], ["C1", [hello]]]);
    for (const unreadable of ["B1", "B2"]) {
      const read = new Map([...historyBySave].filter(([file]) => file !== unreadable));
      const short = [save("B1", 300, 35.5), save("B2", 400, 36)].map((s) => ({ ...s, isDialogueUnreadable: s.file === unreadable }));
      const data = { character, saves: [saves[0], saves[1], ...short, saves[4]], historyBySave: read };
      const next = buildEpisodes(data, () => false).find((e) => e.id === "C1");
      expect(next?.isUnreadable).toBe(true);
    }
  });

  describe("when the newest one cannot be read", () => {
    const [talk, smith, other] = [entry("talk", 1), entry("smith", 2), entry("other", 3)];
    const episodes = ({ isNewestRead, isKnown, ends = 35 }: { isNewestRead: boolean; isKnown: boolean; ends?: number }) =>
      buildEpisodes(
        {
          character,
          // "smith" is given up: C1 was played from A1.
          saves: [saves[0], save("A2", 300, ends), { ...saves[4], isDialogueUnreadable: !isNewestRead }],
          historyBySave: new Map([["A1", [talk]], ["A2", [talk, smith]], ["C1", [talk, other]]].slice(0, isNewestRead ? 3 : 2) as [string, DialogueEntry[]][]),
        },
        () => isKnown,
      ).map((e) => [e.id, e.entries.map(({ key }) => key), e.isUnreadable]);

    it("leave alone the text of the episode whose last lines may be given up", () => {
      expect(episodes({ isNewestRead: true, isKnown: true })).toEqual([["A1", ["talk"], undefined], ["A2", [], undefined], ["C1", ["other"], undefined]]);
      expect(episodes({ isNewestRead: false, isKnown: true })).toEqual([["A1", ["talk"], undefined], ["A2", ["smith"], true], ["C1", [], true]]);
    });

    it("let it be written the first time: the newest one may never be read", () => {
      expect(episodes({ isNewestRead: false, isKnown: false })).toEqual([["A1", ["talk"], undefined], ["A2", ["smith"], undefined], ["C1", [], true]]);
    });

    it("do not number a short session that only has such lines, unless it is known", () => {
      const told = (isNewestRead: boolean, isKnown: boolean) => episodes({ isNewestRead, isKnown, ends: 31 }).map(([id]) => id);
      expect(told(true, true)).toEqual(["A1", "C1"]);
      expect(told(false, false)).toEqual(["A1", "C1"]);
      expect(told(false, true)).toEqual(["A1", "A2", "C1"]);
      // The next episode, though read, would be told against the wrong save.
      const next = buildEpisodes(
        {
          character,
          saves: [saves[0], save("A2", 300, 31), saves[4], { ...saves[5], isDialogueUnreadable: true }],
          historyBySave: new Map([["A1", [talk]], ["A2", [talk, smith]]]),
        },
        () => false,
      );
      expect(next.map((e) => [e.id, e.isUnreadable])).toEqual([["A1", undefined], ["C1", true], ["D1", true]]);
    });

    it("leave alone the episode of the last lines, even when the save read instead adds none", () => {
      const read = (isDialogueUnreadable: boolean) =>
        buildEpisodes({
          character,
          saves: [saves[0], saves[2], { ...saves[4], isDialogueUnreadable }],
          historyBySave: new Map([["A1", [talk, smith]], ["B1", [talk, smith]]]),
        }).map((e) => [e.id, e.isUnreadable]);
      expect(read(true)).toEqual([["A1", true], ["B1", undefined], ["C1", true]]);
      // A save without dialogue that could be read gives no reason to doubt.
      expect(read(false)).toEqual([["A1", undefined], ["B1", undefined], ["C1", undefined]]);
    });
  });

  it("stay, with the saves before them, when their clock is unknown", () => {
    expect(flags({ B1: { playtimeSec: undefined } })).toEqual([
      ["A1", undefined],
      ["B1", true],
      ["C1", undefined],
      ["D1", undefined],
    ]);
    expect(flags({ D1: { playtimeSec: undefined } }).map(([id]) => id)).toEqual(["A1", "B1", "C1", "D1"]);
  });
});
