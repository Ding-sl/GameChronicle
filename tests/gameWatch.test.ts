import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AFTER_EXIT_MS, GAME_POLL_MS, watchGames } from "../src/core/gameWatch";

describe("watchGames", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** A game that is running when the watch starts. */
  async function watching() {
    const state = { isRunning: true, isFailing: false, games: [{ id: "game", processNames: ["Game.exe"] }] };
    const closed: string[] = [];
    const { check, stop } = watchGames({
      games: () => state.games,
      isProcessRunning: async () => {
        if (state.isFailing) throw new Error("no process list");
        return state.isRunning;
      },
      onClosed: (id) => closed.push(id),
    });
    await vi.advanceTimersByTimeAsync(0);
    return { state, closed, check, stop };
  }

  it("tells a closed game once, after the wait", async () => {
    const { state, closed } = await watching();
    state.isRunning = false;
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS + AFTER_EXIT_MS - 1);
    expect(closed).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(closed).toEqual(["game"]);
    await vi.advanceTimersByTimeAsync(10 * GAME_POLL_MS);
    expect(closed).toEqual(["game"]);
  });

  it.each([
    ["seen by the next check", 1000],
    ["just before the end of the wait", AFTER_EXIT_MS - 1000],
  ])("does not tell a game started again during the wait, %s", async (_, delay) => {
    const { state, closed } = await watching();
    state.isRunning = false;
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS + delay);
    state.isRunning = true;
    await vi.advanceTimersByTimeAsync(10 * GAME_POLL_MS);
    expect(closed).toEqual([]);
    // Its next exit counts.
    state.isRunning = false;
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS + AFTER_EXIT_MS);
    expect(closed).toEqual(["game"]);
  });

  it("does not take a failed check for an exit", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { state, closed } = await watching();
    state.isFailing = true;
    await vi.advanceTimersByTimeAsync(10 * GAME_POLL_MS);
    expect(closed).toEqual([]);
  });

  it("waits again when it cannot tell whether the game was started again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { state, closed } = await watching();
    state.isRunning = false;
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS);
    state.isFailing = true;
    await vi.advanceTimersByTimeAsync(3 * AFTER_EXIT_MS);
    expect(closed).toEqual([]);
    state.isFailing = false;
    await vi.advanceTimersByTimeAsync(AFTER_EXIT_MS);
    expect(closed).toEqual(["game"]);
  });

  it("still tells a closed game when the games change during the wait", async () => {
    const { state, closed } = await watching();
    state.isRunning = false;
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS + 1000);
    state.games = [{ id: "other", processNames: ["Other.exe"] }, ...state.games];
    await vi.advanceTimersByTimeAsync(AFTER_EXIT_MS - 1000);
    expect(closed).toEqual(["game"]);
  });

  it.each([
    ["while it runs", 0],
    ["during the wait", GAME_POLL_MS + 1000],
  ])("does not tell a game no longer watched, %s", async (_, delay) => {
    const { state, closed } = await watching();
    const { games } = state;
    state.isRunning = delay === 0;
    await vi.advanceTimersByTimeAsync(delay);
    state.games = [];
    state.isRunning = false;
    await vi.advanceTimersByTimeAsync(10 * GAME_POLL_MS);
    // Nor once it is watched again: nothing tells when it closed.
    state.games = games;
    await vi.advanceTimersByTimeAsync(10 * GAME_POLL_MS);
    expect(closed).toEqual([]);
  });

  it.each([
    ["while it runs", true],
    ["as its exit is confirmed", false],
  ])("does not tell a game taken off the list during a check, %s", async (_, isRunning) => {
    const closed: string[] = [];
    const running: string[][] = [];
    let games = ["game"];
    let isGameRunning = true;
    let isSlow = false;
    const { stop } = watchGames({
      games: () => games.map((id) => ({ id, processNames: [id] })),
      isProcessRunning: async () => {
        if (isSlow) await new Promise((resolve) => setTimeout(resolve, 2000));
        return isGameRunning;
      },
      onChecked: (ids) => running.push([...ids]),
      onClosed: (id) => closed.push(id),
    });
    await vi.advanceTimersByTimeAsync(0);
    isGameRunning = isRunning;
    // To the start of the check that matters: the next one, or the one at the end of the wait.
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS + (isRunning ? 0 : AFTER_EXIT_MS) - 1);
    isSlow = true;
    await vi.advanceTimersByTimeAsync(1000);
    games = [];
    await vi.advanceTimersByTimeAsync(2000);
    expect(running.at(-1)).toEqual([]);
    await vi.advanceTimersByTimeAsync(10 * GAME_POLL_MS);
    expect(closed).toEqual([]);
    stop();
  });

  it("tells a game added to the list, even one that closes before the next turn", async () => {
    const { state, closed, check } = await watching();
    state.isRunning = false;
    state.games = [];
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS + 1000);
    state.isRunning = true;
    state.games = [{ id: "other", processNames: ["Other.exe"] }];
    check();
    await vi.advanceTimersByTimeAsync(1000);
    state.isRunning = false;
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS + AFTER_EXIT_MS);
    expect(closed).toEqual(["other"]);
  });

  it("keeps what a check has seen when a slower one began before it", async () => {
    const closed: string[] = [];
    let isOtherRunning = true;
    let games = ["game"];
    let isSlow = true;
    const { check, stop } = watchGames({
      games: () => games.map((id) => ({ id, processNames: [id] })),
      isProcessRunning: async ([name]) => {
        if (isSlow && name === "game") await new Promise((resolve) => setTimeout(resolve, 2000));
        return name === "game" || isOtherRunning;
      },
      onClosed: (id) => closed.push(id),
    });
    await vi.advanceTimersByTimeAsync(0);
    games = ["game", "other"];
    isSlow = false;
    check();
    await vi.advanceTimersByTimeAsync(3000);
    isOtherRunning = false;
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS + AFTER_EXIT_MS);
    expect(closed).toEqual(["other"]);
    stop();
  });

  it("tells nothing once stopped", async () => {
    const { state, closed, stop } = await watching();
    state.isRunning = false;
    await vi.advanceTimersByTimeAsync(GAME_POLL_MS);
    stop();
    await vi.advanceTimersByTimeAsync(10 * GAME_POLL_MS);
    expect(closed).toEqual([]);
  });
});
