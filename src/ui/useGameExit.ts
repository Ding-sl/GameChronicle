import { useEffect, useRef, useState } from "react";
import type { Io } from "../core/io";

/** How often the process list is checked. */
export const GAME_POLL_MS = 15_000;
/**
 * Lets the game finish writing its last files before the update reads them. Longer than the
 * modules' `SETTLE_MS`: their backup skips files touched more recently, and the save made on
 * quitting would be told without being copied.
 */
export const AFTER_EXIT_MS = 20_000;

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
    let wasRunning = false;
    let exitTimer: ReturnType<typeof setTimeout> | undefined;
    let isWatching = true;
    const check = async () => {
      try {
        const running = await isProcessRunning(processNames);
        if (!isWatching) return;
        if (wasRunning && !running) exitTimer = setTimeout(() => latestOnExit.current(), AFTER_EXIT_MS);
        wasRunning = running;
        setIsRunning(running);
      } catch (error) {
        console.warn("Game process not checked", error);
      }
    };
    void check();
    const interval = setInterval(check, GAME_POLL_MS);
    return () => {
      isWatching = false;
      clearInterval(interval);
      clearTimeout(exitTimer);
    };
  }, [io, processNames]);

  return isRunning;
}
