import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { backgroundParty, closedGames, lastPlayedGame, latestParty, partyById } from "../core/background";
import { UpdateCancelled, updateChronicle, type Progress } from "../core/chronicle";
import type { Io } from "../core/io";
import type { Language } from "../core/language";
import { isLocalWriter, type Writer } from "../core/services";
import type { GameModule } from "../core/types";
import { errorText, type Messages } from "./i18n";
import { progressLabel } from "./progressLabel";
import type { NoticeTarget, UpdateNotice } from "./updateNotice";
import { AFTER_EXIT_MS, GAME_POLL_MS } from "./useGameExit";

/** The chronicle on screen: it updates its own game, as it always has. */
export interface ChronicleHandle {
  gameId: string;
  characterId: string;
  update: () => void;
  /** Stops its update under way, if any; the chronicle is restored. */
  stop: () => void;
}

/** An update under way, the app's own or a chronicle's: the icon's tooltip says it. */
export type ProgressStatus = { kind: "progress"; game: string; progress: Progress };

/** What the last background update did, or is doing; shown in the window and the icon's tooltip. */
export type BackgroundStatus =
  | ProgressStatus
  | { kind: "failed"; game: string; error: unknown }
  /** "Update" from the icon found no chronicle begun (`game` null: no save at all). */
  | { kind: "nothing"; game: string | null };

/**
 * Why an update was asked: only the icon's "Update" says when there is nothing to do;
 * "postponed" writes the texts of a party asked while its game ran, once it has closed.
 */
type Source = "closed" | "tray" | "postponed";

interface Request {
  gameId: string;
  source: Source;
  /** The party of a "postponed" request; the others take the game's latest one. */
  characterId?: string;
}

/** The background update under way: its party once known. */
export interface BackgroundRun {
  game: GameModule;
  characterId: string | null;
  /** Only copies the saves, in silence: nothing to stop. */
  isCopy: boolean;
}

interface Options {
  io: Io | null;
  /** The enabled games, watched while the app runs. */
  games: GameModule[];
  /** Games whose chronicles write themselves when the game closes; the others only copy their saves then. */
  autoUpdateGames: string[];
  writer: Writer | undefined;
  writingLanguage: Language | undefined;
  chronicle: RefObject<ChronicleHandle | null>;
  /** A chronicle's own update, an import, or quitting: background updates wait. */
  isBlocked: boolean;
  /** The Windows notification of an update. */
  startNotice: (target: NoticeTarget) => UpdateNotice;
}

/** Whether the game is running; when that cannot be known, as if it were not. */
async function isGameRunning(io: Io, game: GameModule): Promise<boolean> {
  if (!io.isProcessRunning || !game.processNames?.length) return false;
  try {
    return await io.isProcessRunning(game.processNames);
  } catch (error) {
    console.warn("Game process not checked", error);
    return false;
  }
}

export function backgroundStatusText(status: BackgroundStatus, t: Messages): string {
  switch (status.kind) {
    case "progress":
      return t.background.about(status.game, progressLabel(status.progress, t));
    case "failed":
      return t.background.about(status.game, errorText(t, status.error));
    case "nothing":
      return t.background.nothing(status.game);
  }
}

/**
 * Watches the enabled games and continues a game's chronicle when the game closes, even
 * when no chronicle is on screen; the notification area icon asks the same for the game
 * played last. One update at a time; the others wait their turn.
 */
export function useBackgroundUpdates({ io, games, autoUpdateGames, writer, writingLanguage, chronicle, isBlocked, startNotice }: Options) {
  const [queue, setQueue] = useState<Request[]>([]);
  const [running, setRunning] = useState<BackgroundRun | null>(null);
  const [status, setStatus] = useState<BackgroundStatus | null>(null);
  const [isStopping, setIsStopping] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const latest = useRef({ io, games, autoUpdateGames, writer, writingLanguage, startNotice });
  useEffect(() => {
    latest.current = { io, games, autoUpdateGames, writer, writingLanguage, startNotice };
  });

  /** Per game, the party whose texts wait for the game to close (a model on this PC). */
  const postponed = useRef(new Map<string, string>());

  /**
   * One request per game and party; the icon's, which always writes, takes the place of a
   * closed game's.
   */
  const enqueue = useCallback((request: Request) => {
    setQueue((current) => {
      const queued = current.find((r) => r.gameId === request.gameId && r.characterId === request.characterId);
      if (!queued) return [...current, request];
      return request.source === "tray" ? current.map((r) => (r === queued ? request : r)) : current;
    });
  }, []);

  /** A chronicle's own texts put off until its game closes, or written since. */
  const setPostponed = useCallback((gameId: string, characterId: string, isPostponed: boolean) => {
    if (isPostponed) postponed.current.set(gameId, characterId);
    else if (postponed.current.get(gameId) === characterId) postponed.current.delete(gameId);
  }, []);

  // A game that closes: asked even when its chronicle is on screen, which may be left during
  // the wait; `run` leaves the party to that screen if it is still there.
  useEffect(() => {
    const isProcessRunning = io?.isProcessRunning;
    const watched = games.filter((g) => g.processNames?.length);
    if (!isProcessRunning || watched.length === 0) return;
    let wasRunning = new Set<string>();
    let isWatching = true;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const check = async () => {
      const isRunning = new Set<string>();
      for (const game of watched) {
        try {
          if (await isProcessRunning(game.processNames ?? [])) isRunning.add(game.id);
        } catch (error) {
          console.warn("Game process not checked", error);
          if (wasRunning.has(game.id)) isRunning.add(game.id); // not known: as it was
        }
      }
      if (!isWatching) return;
      for (const gameId of closedGames(wasRunning, isRunning)) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          enqueue({ gameId, source: "closed" });
        }, AFTER_EXIT_MS);
        timers.add(timer);
      }
      wasRunning = isRunning;
    };
    void check();
    const interval = setInterval(check, GAME_POLL_MS);
    return () => {
      isWatching = false;
      clearInterval(interval);
      for (const timer of timers) clearTimeout(timer);
    };
  }, [io, games, enqueue]);

  const run = useCallback(async ({ gameId, source, characterId }: Request) => {
    const { io, games, autoUpdateGames, writer, writingLanguage, startNotice } = latest.current;
    const game = games.find((g) => g.id === gameId);
    if (!io || !game || !writer || !writingLanguage) return;
    const abort = new AbortController();
    controller.current = abort;
    setRunning({ game, characterId: null, isCopy: false });
    let notice: UpdateNotice | null = null;
    try {
      const found = source === "postponed" && characterId ? await partyById(io, game, characterId) : await latestParty(io, game);
      // The icon only continues a chronicle begun; a closed game's saves are copied all the same.
      if (!found || (source === "tray" && !found.isBegun)) {
        if (source === "tray") setStatus({ kind: "nothing", game: game.name });
        return;
      }
      const { party, isBegun } = found;
      // Texts put off for this game's party: written now that it has closed. Those of another
      // party (the player changed meanwhile) get a request of their own.
      const postponedId = source === "closed" ? postponed.current.get(game.id) : undefined;
      if (postponedId !== undefined) postponed.current.delete(game.id);
      if (postponedId !== undefined && postponedId !== party.id) {
        enqueue({ gameId, source: "postponed", characterId: postponedId });
      }
      const isPostponed = source === "postponed" || postponedId === party.id;
      // That party's chronicle is on screen: it updates itself, on opening or when its game
      // closes; texts put off until then are asked of it.
      const screen = chronicle.current;
      if (screen?.gameId === gameId && screen.characterId === party.id) {
        if (isPostponed) screen.update();
        return;
      }
      // Written on demand, or not begun: the saves are copied in silence, so none is lost meanwhile.
      const isCopy = source === "closed" && !isPostponed && (!isBegun || !autoUpdateGames.includes(game.id));
      setRunning({ game, characterId: party.id, isCopy });
      if (!isCopy) {
        notice = startNotice({ gameId: game.id, gameName: game.name, characterId: party.id, partyName: party.name });
      }
      // A model on this PC would slow down the running game: its texts wait for the game to close.
      const isWaiting = !isCopy && isLocalWriter(writer) && (await isGameRunning(io, game));
      if (!isCopy) setPostponed(game.id, party.id, isWaiting);
      const isBackupOnly = isCopy || isWaiting;
      await updateChronicle(io, game, party.id, {
        full: false,
        isBackupOnly,
        writer,
        language: writingLanguage,
        signal: abort.signal,
        onProgress: (progress) => {
          if (isCopy) return;
          setStatus({ kind: "progress", game: game.name, progress });
          notice?.progress(progress);
        },
      });
    } catch (error) {
      setStatus({ kind: "failed", game: game.name, error });
      if (error instanceof UpdateCancelled) notice?.cancelled();
      else notice?.failed(error);
    } finally {
      controller.current = null;
      setRunning(null);
      setIsStopping(false);
    }
  }, [chronicle, enqueue, setPostponed]);

  useEffect(() => {
    if (running || isBlocked || queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    void run(next);
  }, [queue, running, isBlocked, run]);

  /**
   * The icon's "Update": the party of the game played last, by its chronicle on screen when
   * that is the one shown; another party of the same game on screen is left alone.
   */
  const updateLastPlayed = useCallback(async () => {
    const { io, games } = latest.current;
    if (!io) return;
    const game = await lastPlayedGame(io, games);
    if (!game) return setStatus({ kind: "nothing", game: null });
    const screen = chronicle.current;
    // Not read: `run` tries again and reports the failure.
    const party = screen?.gameId === game.id ? await backgroundParty(io, game).catch(() => null) : null;
    if (screen && party?.id === screen.characterId) return screen.update();
    enqueue({ gameId: game.id, source: "tray" });
  }, [chronicle, enqueue]);

  /** Stops the update under way and drops those waiting. */
  const stop = useCallback(() => {
    setQueue([]);
    if (!controller.current) return;
    setIsStopping(true);
    controller.current.abort();
  }, []);

  const dismiss = useCallback(() => setStatus(null), []);

  return { running, status, isStopping, updateLastPlayed, stop, dismiss, setPostponed };
}
