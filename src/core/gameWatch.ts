/** Watches the games' processes, for what is done once a game has closed. */
import { closedGames } from "./background";

/** How often the process list is checked. */
export const GAME_POLL_MS = 15_000;
/**
 * Lets the game finish writing its last files before they are read. Longer than the modules'
 * `SETTLE_MS`: their backup skips files touched more recently, and the save made on quitting
 * would be told without being copied.
 */
export const AFTER_EXIT_MS = 20_000;

export interface GameWatch {
  /** The games to watch, asked at each check: a change of the list forgets nothing of those still in it. */
  games(): { id: string; processNames: string[] }[];
  isProcessRunning(names: string[]): Promise<boolean>;
  /** Called after each check. */
  onChecked?(running: ReadonlySet<string>): void;
  /** Called once a game has closed, unless it was started again within `AFTER_EXIT_MS`. */
  onClosed(gameId: string): void;
}

export interface RunningWatch {
  /** Checks at once: a game added to the list may close before the next turn. */
  check(): void;
  stop(): void;
}

/** Starts watching. */
export function watchGames({ games, isProcessRunning, onChecked, onClosed }: GameWatch): RunningWatch {
  let running = new Set<string>();
  let isWatching = true;
  const exits = new Map<string, ReturnType<typeof setTimeout>>();

  const cancelExit = (gameId: string) => {
    clearTimeout(exits.get(gameId));
    exits.delete(gameId);
  };
  const waitForExit = (gameId: string) => exits.set(gameId, setTimeout(() => void confirmExit(gameId), AFTER_EXIT_MS));
  const scan = async (): Promise<ReadonlySet<string>> => {
    const found = new Set<string>();
    const unknown = new Set<string>();
    const watched = games();
    for (const { id, processNames } of watched) {
      try {
        if (await isProcessRunning(processNames)) found.add(id);
      } catch (error) {
        console.warn("Game process not checked", error);
        unknown.add(id);
        if (running.has(id)) found.add(id); // as it was
      }
    }
    if (!isWatching) return unknown;
    // The list may have changed during the checks: a game taken off it is no longer watched.
    const stillThere = games();
    const isWatched = (gameId: string) => [watched, stillThere].every((list) => list.some(({ id }) => id === gameId));
    for (const gameId of [...found].filter((id) => !isWatched(id))) found.delete(gameId);
    for (const gameId of [...exits.keys()].filter((id) => found.has(id) || !isWatched(id))) cancelExit(gameId);
    for (const gameId of closedGames(running, found).filter(isWatched)) waitForExit(gameId);
    running = found;
    onChecked?.(running);
    return unknown;
  };
  let lastScan: Promise<unknown> = Promise.resolve();
  /** Returns the games whose state could not be known. One scan at a time: a slow one must not undo what the next has seen. */
  const check = (): Promise<ReadonlySet<string>> => {
    const next = lastScan.then(scan);
    lastScan = next;
    return next;
  };
  /** The game may have been started again since the last check. */
  const confirmExit = async (gameId: string) => {
    const exit = exits.get(gameId);
    const unknown = await check();
    if (!isWatching || exits.get(gameId) !== exit) return;
    if (unknown.has(gameId)) return void waitForExit(gameId);
    exits.delete(gameId);
    onClosed(gameId);
  };

  void check();
  const interval = setInterval(() => void check(), GAME_POLL_MS);
  return {
    check: () => void check(),
    stop() {
      isWatching = false;
      clearInterval(interval);
      for (const exit of exits.values()) clearTimeout(exit);
    },
  };
}
