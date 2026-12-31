import { useEffect, useRef, useState } from "react";
import { watchGames } from "../core/gameWatch";
import type { Io } from "../core/io";

/**
 * Watches the game's process while the chronicle is open and calls `onExit` once the game
 * has closed. Returns whether the game is running, for the screen to say so. Does
 * nothing for a game without `processNames` or outside the app.
 */
export function useGameExit(io: Io, processNames: string[] | undefined, onExit: () => void): boolean {
  const [isRunning, setIsRunning] = useState(false);
  const latestOnExit = useRef(onExit);

  useEffect(() => {
    latestOnExit.current = onExit;
  });

  useEffect(() => {
    const isProcessRunning = io.isProcessRunning;
    if (!isProcessRunning || !processNames?.length) return;
    return watchGames({
      games: [{ id: "game", processNames }],
      isProcessRunning,
      onChecked: (running) => setIsRunning(running.size > 0),
      onClosed: () => latestOnExit.current(),
    });
  }, [io, processNames]);

  return isRunning;
}
