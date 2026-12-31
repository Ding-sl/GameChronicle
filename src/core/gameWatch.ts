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
  games: { id: string; processNames: string[] }[];
  isProcessRunning(names: string[]): Promise<boolean>;
  /** Called after each check. */
  onChecked?(running: ReadonlySet<string>): void;
  /** Called once a game has closed, unless it was started again within `AFTER_EXIT_MS`. */
  onClosed(gameId: string): void;
}

/** Starts watching; returns what stops it. */
export function watchGames({ games, isProcessRunning, onChecked, onClosed }: GameWatch): () => void {
  let running = new Set<string>();
  let isWatching = true;
  const exits = new Map<string, ReturnType<typeof setTimeout>>();

  const cancelExit = (gameId: string) => {
    clearTimeout(exits.get(gameId));
    exits.delete(gameId);
  };
  const check = async () => {
    const found = new Set<string>();
    for (const { id, processNames } of games) {
      try {
        if (await isProcessRunning(processNames)) found.add(id);
      } catch (error) {
        console.warn("Game process not checked", error);
        if (running.has(id)) found.add(id); // not known: as it was
      }
    }
    if (!isWatching) return;
    for (const gameId of found) cancelExit(gameId);
    for (const gameId of closedGames(running, found)) exits.set(gameId, setTimeout(() => void confirmExit(gameId), AFTER_EXIT_MS));
    running = found;
    onChecked?.(running);
  };
  /** The game may have been started again since the last check. */
  const confirmExit = async (gameId: string) => {
    const exit = exits.get(gameId);
    await check();
    if (!isWatching || exits.get(gameId) !== exit) return;
    exits.delete(gameId);
    onClosed(gameId);
  };

  void check();
  const interval = setInterval(() => void check(), GAME_POLL_MS);
  return () => {
    isWatching = false;
    clearInterval(interval);
    for (const exit of exits.values()) clearTimeout(exit);
  };
}
