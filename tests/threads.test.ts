import { describe, expect, it } from "vitest";
import { NO_PRIOR_STORY, statusPrompt } from "../src/core/prompts";
import { changeDismissed, loadDismissed, saveDismissed, settledDismissed, type StoredStatus } from "../src/core/store";
import {
  dismissedThreads,
  dismissThread,
  findDismissed,
  keepThreads,
  mergeDismissed,
  parseDismissed,
  restoreThread,
  restoreThreads,
  visibleThreads,
  type DismissedThread,
} from "../src/core/threads";
import type { EpisodeSource } from "../src/core/timeline";
import { filesIo } from "./skyrimFixtures";

const remove = (list: DismissedThread[], text: string, now: Date) => dismissThread(list, { text }, false, now);
const at = (day: number) => new Date(Date.UTC(2026, 11, day));
const shown = (written: StoredStatus, list: DismissedThread[]) => visibleThreads(written, list).map((t) => t.text);
const status = (openThreads: string[], day = 1): StoredStatus => ({
  whereNow: "Riverwood.",
  openThreads,
  sourceHash: "h",
  generatedAt: at(day).toISOString(),
});

const last = { saves: [{ file: "A", realTimeMs: at(12).getTime() }], startRealMs: at(10).getTime(), entries: [] } as unknown as EpisodeSource;

describe("threads removed from the status", () => {
  it("hides a removed thread, and shows it again at its place once put back", () => {
    const written = status(["Sell the claw", "See Gerdur"]);
    const removed = remove([], " Sell the claw ", at(2));
    expect(shown(written, removed)).toEqual(["See Gerdur"]);
    expect(findDismissed(removed, "Sell the claw")).toBeDefined();
    const restored = restoreThread(removed, "Sell the claw", at(3));
    expect(shown(written, restored)).toEqual(["Sell the claw", "See Gerdur"]);
    expect(dismissedThreads(restored)).toEqual([]);
  });

  it("shows a thread put back after a rewrite, until the next one", () => {
    const list = restoreThread(remove([], "Sell the claw", at(2)), "Sell the claw", at(5));
    expect(shown(status(["See Gerdur"], 4), list)).toEqual(["See Gerdur", "Sell the claw"]);
    expect(shown(status(["See Gerdur"], 6), list)).toEqual(["See Gerdur"]);
  });

  it("removes again a thread put back, once, and lists the latest removed first", () => {
    let list = restoreThread(remove([], "A", at(1)), "A", at(2));
    list = remove(remove(list, "B", at(3)), "A", at(4));
    expect(dismissedThreads(list).map((d) => d.text)).toEqual(["A", "B"]);
  });

  it("merges two lists by text, the latest change first", () => {
    const here = remove([], "A", at(1));
    const there = remove(restoreThread(here, "A", at(2)), "B", at(1));
    expect(dismissedThreads(mergeDismissed(here, there)).map((d) => d.text)).toEqual(["B"]);
    expect(mergeDismissed(there, here)).toEqual(there);
  });

  it("keeps the language each thread was written in", () => {
    const list = restoreThread(dismissThread([], { text: "Vendre la griffe", language: "fr" }, false, at(2)), "Vendre la griffe", at(5));
    expect(visibleThreads({ ...status(["See Gerdur"], 4), language: "en" }, list)).toMatchObject([
      { text: "See Gerdur", language: "en" },
      { text: "Vendre la griffe", language: "fr" },
    ]);
  });

  it("lets the last session bring back only what was removed before it", () => {
    const list = remove(remove([], "Sell the claw", at(9)), "See Gerdur", at(11));
    // "See Gerdur" was removed during the session, before its first save.
    const openThreads = keepThreads(["Sell the claw", "See Gerdur", "Find Lydia"], list, last, 6);
    expect(openThreads).toEqual(["Sell the claw", "Find Lydia"]);
    const dismissed = restoreThreads(list, openThreads, last, at(12));
    expect(dismissedThreads(dismissed).map((d) => d.text)).toEqual(["See Gerdur"]);
    expect(shown(status(openThreads, 12), dismissed)).toEqual(openThreads);
  });

  it("leaves a thread among the removed ones when the cap leaves it out", () => {
    const list = remove([], "Sell the claw", at(9));
    const openThreads = keepThreads(["A", "B", "C", "Sell the claw"], list, last, 3);
    expect(openThreads).toEqual(["A", "B", "C"]);
    expect(restoreThreads(list, openThreads, last, at(12))).toBe(list);
  });

  it("keeps a thread removed while the status was being written", () => {
    const openThreads = keepThreads(["Sell the claw"], [], last, 3);
    const list = remove([], "Sell the claw", at(13));
    const dismissed = restoreThreads(list, openThreads, last, at(14));
    expect(dismissed).toBe(list);
    expect(shown(status(openThreads, 14), dismissed)).toEqual([]);
  });

  it("recognizes a thread the model wrote with spaces around it", () => {
    const written = status([" Sell the claw "]);
    expect(shown(written, [])).toEqual(["Sell the claw"]);
    expect(shown(written, remove([], "Sell the claw", at(2)))).toEqual([]);
  });

  it("makes changes asked together one after the other", async () => {
    const io = filesIo({});
    const first = changeDismissed(io, "game", "C", (list) => remove(list, "A", at(1)));
    const failed = changeDismissed(io, "game", "C", () => {
      throw new Error("no");
    });
    const second = changeDismissed(io, "game", "C", (list) => remove(list, "B", at(2)));
    expect((await settledDismissed(io, "game", "C")).map((d) => d.text)).toEqual(["A", "B"]);
    await expect(failed).rejects.toThrow("no");
    await Promise.all([first, second]);
  });

  it("saves and loads the list, and refuses a malformed file", async () => {
    const io = filesIo({});
    expect(await loadDismissed(io, "game", "C")).toEqual([]);
    const list = remove([], "A", at(1));
    await saveDismissed(io, "game", "C", list);
    expect(await loadDismissed(io, "game", "C")).toEqual(list);
    expect(() => parseDismissed({})).toThrow();
    expect(() => parseDismissed({ items: [{ text: "A" }] })).toThrow(/thread 1/);
    expect(() => parseDismissed({ items: [{ ...list[0], language: "xx" }] })).toThrow(/thread 1/);
  });
});

describe("status prompt and the removed threads", () => {
  const character = { id: "0A1B2C3D", name: "Brynja", lastPlayedMs: 0, saveCount: 1 };
  const prompt = (dismissed?: ReturnType<typeof remove>) =>
    statusPrompt("Skyrim", character, NO_PRIOR_STORY, last, "en", { dismissed });

  it("is unchanged when none was removed", () => {
    expect(prompt([])).toBe(prompt());
    expect(prompt()).not.toContain("REMOVED");
  });

  it("lets only those removed before the last session come back", () => {
    const recent = prompt(remove([], "Sell the claw", at(11)));
    expect(recent).toContain("- Sell the claw\n");
    expect(recent).toContain("Never give a lead the player removed again");
    expect(recent).not.toContain("may come back");
    const earlier = prompt(remove([], "Sell the claw", at(9)));
    expect(earlier).toContain("- Sell the claw (removed before the last session)");
    expect(earlier).toContain("may come back");
  });

  it("recalls the latest thirty", () => {
    let list = remove([], "Lead 0.", at(1));
    for (let i = 1; i <= 30; i++) list = remove(list, `Lead ${i}.`, new Date(at(1).getTime() + i));
    const text = prompt(dismissedThreads(list));
    expect(text).toContain("- Lead 30.");
    expect(text).toContain("- Lead 1.");
    expect(text).not.toContain("- Lead 0.");
  });
});
