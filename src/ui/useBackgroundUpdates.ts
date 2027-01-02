import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { backgroundParty, lastPlayedGame, latestParty } from "../core/background";
import { watchGames, type RunningWatch } from "../core/gameWatch";
import { UpdateCancelled, updateChronicle, type Progress } from "../core/chronicle";
import type { Io } from "../core/io";
import type { Language } from "../core/language";
import { isLocalWriter, type Writer } from "../core/services";
import type { GameModule } from "../core/types";
import { errorText, type Messages } from "./i18n";
import { progressLabel } from "./progressLabel";
import type { NoticeTarget, UpdateNotice } from "./updateNotice";

/** The chronicle on screen: it updates its own game, as it always has. */
export interface ChronicleHandle {
  gameId: string;
  characterId: string;
  update: () => void;
  /** Its game has closed: continues the chronicle, or only copies the saves. */
  gameClosed: () => void;
  /** An update or a copy of its own is under way, even one the app has not been told of yet. */
  isBusy: () => boolean;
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

/** What a game's update was asked for; one request per game holds both. */
interface Request {
  gameId: string;
  /** The icon's "Update": it writes, and says when there is nothing to do. */
  isAsked: boolean;
  /** The game closed: its saves are copied at least, even for a chronicle not begun. */
  isClosed: boolean;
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
  /** The game whose chronicle is on screen, or being opened. */
  openGame: string | null;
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
export function useBackgroundUpdates({ io, games, autoUpdateGames, writer, writingLanguage, chronicle, openGame, isBlocked, startNotice }: Options) {
  const [queue, setQueue] = useState<Request[]>([]);
  const [running, setRunning] = useState<BackgroundRun | null>(null);
  const [status, setStatus] = useState<BackgroundStatus | null>(null);
  const [isStopping, setIsStopping] = useState(false);
  /** The enabled games that are running, as of the last check. */
  const [runningGames, setRunningGames] = useState<ReadonlySet<string>>(new Set());
  const controller = useRef<AbortController | null>(null);
  const latest = useRef({ io, games, autoUpdateGames, writer, writingLanguage, startNotice });
  useEffect(() => {
    latest.current = { io, games, autoUpdateGames, writer, writingLanguage, startNotice };
  });

  /** One request per game: a second one adds what it asks to the one waiting. */
  const enqueue = useCallback((request: Request) => {
    setQueue((current) => {
      const queued = current.find((r) => r.gameId === request.gameId);
      if (!queued) return [...current, request];
      const merged = { ...queued, isAsked: queued.isAsked || request.isAsked, isClosed: queued.isClosed || request.isClosed };
      return current.map((r) => (r === queued ? merged : r));
    });
  }, []);

  // One watch for as long as the app runs: started again at each change of the settings, it would
  // forget the game that has just closed. Asked even when the chronicle is on screen, which may be
  // left meanwhile; `run` leaves the party to that screen if it is still there.
  const watch = useRef<RunningWatch | null>(null);
  useEffect(() => {
    const isProcessRunning = io?.isProcessRunning;
    if (!isProcessRunning) return;
    const started = watchGames({
      games: () =>
        latest.current.games.flatMap(({ id, processNames }) => (processNames?.length ? [{ id, processNames }] : [])),
      isProcessRunning,
      onChecked: (found) =>
        setRunningGames((current) => (current.size === found.size && [...found].every((id) => current.has(id)) ? current : found)),
      onClosed: (gameId) => {
        if (chronicle.current?.gameId === gameId) chronicle.current.gameClosed();
        enqueue({ gameId, isAsked: false, isClosed: true });
      },
    });
    watch.current = started;
    return () => started.stop();
  }, [io, chronicle, enqueue]);

  // A game just enabled may close before the next turn; a chronicle that opens says whether its game runs.
  useEffect(() => watch.current?.check(), [games, openGame]);

  const run = useCallback(async ({ gameId, isAsked, isClosed }: Request) => {
    const { io, games, autoUpdateGames, writer, writingLanguage, startNotice } = latest.current;
    const game = games.find((g) => g.id === gameId);
    if (!io || !game || !writer || !writingLanguage) return;
    const abort = new AbortController();
    controller.current = abort;
    // Silent until it is known to write: a copy shows no Stop.
    setRunning({ game, characterId: null, isCopy: !isAsked });
    let notice: UpdateNotice | null = null;
    try {
      const found = await latestParty(io, game);
      // The icon only continues a chronicle begun; a closed game's saves are copied all the same.
      if (isAsked && !found?.isBegun) setStatus({ kind: "nothing", game: game.name });
      if (!found || (!found.isBegun && !isClosed)) return;
      const { party, isBegun } = found;
      // That party's chronicle is on screen: it updates itself when its game closes, and the
      // icon's request, asked before it opened, goes to it.
      const screen = chronicle.current;
      if (screen?.gameId === gameId && screen.characterId === party.id) {
        if (isAsked && isBegun) screen.update();
        return;
      }
      // Written on demand, or not begun: the saves are copied in silence, so none is lost meanwhile.
      const isCopy = !isBegun || (!isAsked && !autoUpdateGames.includes(game.id));
      setRunning({ game, characterId: party.id, isCopy });
      if (!isCopy) {
        notice = startNotice({ gameId: game.id, gameName: game.name, characterId: party.id, partyName: party.name });
      }
      // An automatic update with a model on this PC would slow down the game started again:
      // its texts wait for the game to close. The icon's, asked by the player, writes.
      const isWaiting = !isAsked && !isCopy && isLocalWriter(writer) && (await isGameRunning(io, game));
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
  }, [chronicle]);

  useEffect(() => {
    // The chronicle on screen starts its own first when its game closes: `isBlocked` follows one render later.
    if (running || isBlocked || chronicle.current?.isBusy() || queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    void run(next);
  }, [queue, running, isBlocked, chronicle, run]);

  /**
   * The icon's "Update": the party of the game played last, by its chronicle on screen when
   * that is the one shown; another party of the same game on screen is left alone.
   */
  const updateLastPlayed = useCallback(async () => {
    const { io, games } = latest.current;
    if (!io) return;
    const game = await lastPlayedGame(io, games);
    if (!game) return setStatus({ kind: "nothing", game: null });
    // Not read: `run` tries again and reports the failure.
    const party = chronicle.current?.gameId === game.id ? await backgroundParty(io, game).catch(() => null) : null;
    // Read again: the screen may have been left meanwhile, and its update could no longer be stopped.
    const screen = chronicle.current;
    if (screen?.gameId === game.id && screen.characterId === party?.id) return screen.update();
    enqueue({ gameId: game.id, isAsked: true, isClosed: false });
  }, [chronicle, enqueue]);

  /** Stops the update under way and drops those waiting. */
  const stop = useCallback(() => {
    setQueue([]);
    if (!controller.current) return;
    setIsStopping(true);
    controller.current.abort();
  }, []);

  const dismiss = useCallback(() => setStatus(null), []);

  return { running, runningGames, status, isStopping, updateLastPlayed, stop, dismiss };
}
