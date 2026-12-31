import { describe, expect, it } from "vitest";
import { followHistory, neededSaves, type CandidateSave, type History, type SaveLog } from "../src/core/games/baldursgate3/history";
import { canonicalChain, splitSessions } from "../src/core/timeline";

const MIN = 60;
/** A conversation a minute; a save keeps the last ones. */
const KEPT = 5;
const log = (from: number, to: number, branch = "") =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => ({ key: `${branch}${from + i}`, clockSec: (from + i) * MIN, lines: [{ textId: "a" }] })).slice(-KEPT);
const at = (minutes: number, clockStart = 0, kept = log(clockStart, minutes)): SaveLog => ({
  playtimeSec: minutes * MIN,
  clockSec: (minutes - clockStart) * MIN,
  log: kept.map((d) => ({ ...d, clockSec: d.clockSec - clockStart * MIN })),
});
const follow = (...saves: SaveLog[]) => saves.reduce<History>((history, save) => followHistory(history, save), []);
const keys = (history: History) => history.map((t) => Number(t.dialogue.key)).join();
const upTo = (n: number, from = 0) => Array.from({ length: n - from }, (_, i) => i + from).join();

describe("history of Baldur's Gate 3's conversations", () => {
  it("puts together what each save has kept", () => {
    expect(keys(follow(at(4), at(8), at(12)))).toBe(upTo(12));
    // Nobody can tell what was said between two saves too far apart.
    expect(keys(follow(at(4), at(12)))).toBe("0,1,2,3,7,8,9,10,11");
  });

  it("goes on when the game's clock starts over, with an emptied log", () => {
    const history = follow(at(4), at(8), at(11, 9), at(13, 9));
    expect(keys(history)).toBe("0,1,2,3,4,5,6,7,9,10,11,12");
    expect(history.map((t) => t.atSec)).toEqual([...history.map((t) => t.atSec)].sort((a, b) => a - b));
  });

  it("forgets what was played after the save the player went back to", () => {
    const again = { ...at(7), log: [...log(0, 4), ...log(4, 7).map((d) => ({ ...d, key: `1${d.key}` }))].slice(-KEPT) };
    expect(keys(follow(at(4), at(6), again))).toBe("0,1,2,3,14,15,16");
  });

  it("allows for hours played that are only known to the minute", () => {
    const late = at(8);
    expect(keys(follow(at(4), { ...late, playtimeSec: late.playtimeSec + 59 }, at(12)))).toBe(upTo(12));
  });
});

const T0 = 1_700_000_000_000;
let count = 0;
/** A save made as many minutes after the first one as it has been played, or at `wallMin`. */
const save = (minutes: number, more: Partial<CandidateSave> & { wallMin?: number } = {}): CandidateSave => {
  const { wallMin = minutes, ...rest } = more;
  return {
    ...at(minutes),
    info: { file: `s${count++}`, realTimeMs: T0 + wallMin * MIN * 1000, playtimeSec: minutes * MIN },
    isCopied: false,
    ...rest,
  };
};
const minutesOf = (needed: Set<CandidateSave["info"]>) => [...needed].map((s) => s.playtimeSec! / MIN).sort((a, b) => a - b);

describe("saves Baldur's Gate 3's story needs", () => {
  it("are those that keep every conversation, and the last one of the session", () => {
    const saves = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => save(m));
    const needed = minutesOf(neededSaves(saves));
    expect(needed.length).toBeLessThan(saves.length / 2);
    expect(needed[needed.length - 1]).toBe(12);
    expect(keys(follow(...needed.map((m) => at(m))))).toBe(upTo(12));
  });

  it("are the same once the others are gone", () => {
    const saves = [1, 3, 4, 6, 7, 9, 200, 201, 203, 204].map((m) => save(m, { wallMin: m < 100 ? m : m + 5000 }));
    const first = neededSaves(saves);
    const copied = saves.filter((s) => first.has(s.info)).map((s) => ({ ...s, isCopied: true }));
    expect(minutesOf(neededSaves(copied))).toEqual(minutesOf(first));
    expect(minutesOf(neededSaves(saves.map((s) => ({ ...s, isCopied: first.has(s.info) }))))).toEqual(minutesOf(first));
  });

  it("keep those already copied, even when the others would do", () => {
    const saves = [save(1), save(2, { isCopied: true }), save(3), save(4)];
    expect(minutesOf(neededSaves(saves))).toEqual([2, 4]);
  });

  it("have the last one of each session", () => {
    const evening = 24 * 60;
    const saves = [save(1), save(2), save(3, { wallMin: evening }), save(4, { wallMin: evening + 1 })];
    expect(minutesOf(neededSaves(saves))).toEqual([2, 4]);
  });

  it("keep a session in one piece when its saves are far apart", () => {
    // Without the ones in the middle, the hours that went by would look like a break.
    const none = (minutes: number, wallMin: number) => save(minutes, { wallMin, log: [] });
    const saves = [none(0, 0), none(200, 215), none(400, 430), none(600, 645), none(800, 860)];
    const needed = neededSaves(saves);
    const left = saves.map((s) => s.info).filter((s) => needed.has(s));
    expect(splitSessions(left)).toHaveLength(splitSessions(saves.map((s) => s.info)).length);
  });

  it("have the first one made in each place", () => {
    const place = (minutes: number, name?: string) => save(minutes, { place: name });
    const saves = [place(1, "Mill"), place(2, "Tower"), place(3, "Mill"), place(4), place(5, "Mill")];
    expect(minutesOf(neededSaves(saves))).toEqual([1, 2, 5]);
  });

  it("are kept when they alone have the end of a conversation", () => {
    const cut = (minutes: number, texts: string, more: ReturnType<typeof log> = []) =>
      save(minutes, { log: [{ key: "5", clockSec: 5 * MIN, lines: [...texts].map((textId) => ({ textId })) }, ...more] });
    const last = save(20, { log: log(12, 20) });
    expect(minutesOf(neededSaves([{ ...cut(6, "a"), isCopied: true }, cut(8, "abc"), last]))).toEqual([6, 8, 20]);
    expect(minutesOf(neededSaves([{ ...cut(6, "abc"), isCopied: true }, cut(8, "abc"), last]))).toEqual([6, 20]);
    // As long, and another answer.
    expect(minutesOf(neededSaves([{ ...cut(6, "abc"), isCopied: true }, cut(8, "abd"), last]))).toEqual([6, 8, 20]);
  });

  it("still tell a branch that was abandoned, whose saves stay too", () => {
    const saves = [save(1), save(3), save(5), save(2, { wallMin: 6 }), save(4, { wallMin: 8 }), save(6, { wallMin: 10 })];
    const needed = neededSaves(saves);
    const left = saves.map((s) => s.info).filter((s) => needed.has(s));
    const chain = canonicalChain(saves.map((s) => s.info));
    expect(canonicalChain(left).every((s) => chain.includes(s))).toBe(true);
    // Its last save: the player may go back to it.
    expect(minutesOf(needed)).toContain(5);
  });
});
