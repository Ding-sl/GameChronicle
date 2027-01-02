import { FileDown, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { chapterOf, groupChapters } from "../core/chapters";
import {
  correctEpisode,
  countEpisodesToWrite,
  isKeptCorrection,
  loadView,
  restoreEpisodeVersion,
  UpdateCancelled,
  updateChronicle,
  withChronicle,
  withEpisodeNote,
  withText,
  type ChronicleView,
  type EpisodeView,
} from "../core/chronicle";
import { isServiceError } from "../core/errors";
import type { CorrectionDraft } from "../core/history";
import type { Io } from "../core/io";
import { activeQuests } from "../core/journal";
import { hasJourney } from "../core/journey";
import { LEGACY_WRITING_LANGUAGE, type Language } from "../core/language";
import { matchesAll, queryWords } from "../core/search";
import { isLocalWriter, isServer, writerName, type Writer } from "../core/services";
import { saveNotes, type Chronicle, type Notes } from "../core/store";
import { dismissedThreads, visibleThreads } from "../core/threads";
import type { GameModule } from "../core/types";
import { ChapterSection } from "./ChapterSection";
import { EpisodeCard } from "./EpisodeCard";
import { chronicleMarkdown, exportFileName } from "./exportMarkdown";
import { GameArt } from "./GameArt";
import { errorText, formatDateTime } from "./i18n";
import { useI18n } from "./i18n/context";
import { IconButton } from "./IconButton";
import { BookLoader, Loading } from "./Loading";
import { JourneySection } from "./JourneySection";
import { Modal } from "./Modal";
import { progressLabel } from "./progressLabel";
import { QuestPanel } from "./QuestPanel";
import { SearchField } from "./SearchField";
import { StatusCard } from "./StatusCard";
import { TableOfContents } from "./TableOfContents";
import { TodoSection } from "./TodoSection";
import type { NoticeTarget, UpdateNotice } from "./updateNotice";
import type { ChronicleHandle, ProgressStatus } from "./useBackgroundUpdates";
import { useDismissedThreads } from "./useDismissedThreads";
import { useTodos, type EpisodeChoice, type TodoControls } from "./useTodos";

/**
 * What an update does: "write", asked by the player, writes every text missing; "auto" does
 * the same on its own, but only copies the saves while the game runs with a model on this
 * PC, which leaves its power to the game until it closes (checked as it starts, also when it
 * waited its turn); "copy" only copies them, in silence, for a game written on demand.
 */
type UpdateMode = "write" | "auto" | "copy";

/** What runs: an update, or the texts told from an episode the player just corrected. */
type RunMode = UpdateMode | "correction";

/** An update asked while another runs: it runs next. */
interface Pending {
  full: boolean;
  mode: UpdateMode;
}

const MODE_RANK: Record<UpdateMode, number> = { copy: 0, auto: 1, write: 2 };

/** Updates asked while one runs make one, which does all that any of them asked. */
function mergePending(current: Pending | null, full: boolean, mode: UpdateMode): Pending {
  if (!current) return { full, mode };
  return { full: full || current.full, mode: MODE_RANK[mode] > MODE_RANK[current.mode] ? mode : current.mode };
}

interface Props {
  io: Io;
  game: GameModule;
  characterId: string;
  /** What writes new texts. */
  writer: Writer;
  /** Language new texts are written in. */
  writingLanguage: Language;
  /** Texts are written on opening and when the game closes; otherwise only the saves are copied then. */
  isAutoUpdate: boolean;
  /** The game is running, as of the last check. */
  isGameRunning: boolean;
  /** Lets the app lock navigation while an update runs or waits. */
  onBusyChange: (isBusy: boolean) => void;
  /** The game an update of the app's own is writing, if any: this screen's updates wait for it. */
  otherUpdate: string | null;
  /** Each step of this screen's update, then null at its end: the notification area icon says it. */
  onProgress: (status: ProgressStatus | null) => void;
  /** Opens this game's own settings; `from` gets the focus back. */
  onOpenGameSettings: (from: HTMLElement) => void;
  /** Opens the diagnostics; `from` gets the focus back. */
  onOpenDiagnostics: (from: HTMLElement) => void;
  /** Lets the app ask this screen to update or stop (notification area icon, game closed, quitting). */
  onHandle: (handle: ChronicleHandle | null) => void;
  /** The Windows notification of an update. */
  startNotice: (target: NoticeTarget) => UpdateNotice;
}

/** When anything was last written for this character (an episode or "Statut"). */
function lastWrittenMs(chronicle: Chronicle): number | null {
  const times = [chronicle.status, ...Object.values(chronicle.episodes)]
    .map((text) => (text ? Date.parse(text.generatedAt) : NaN))
    .filter((ms) => !Number.isNaN(ms));
  return times.length > 0 ? Math.max(...times) : null;
}

export function ChronicleScreen({
  io,
  game,
  characterId,
  writer,
  writingLanguage,
  isAutoUpdate,
  isGameRunning,
  onBusyChange,
  otherUpdate,
  onProgress,
  onOpenGameSettings,
  onOpenDiagnostics,
  onHandle,
  startNotice,
}: Props) {
  const { language, t } = useI18n();
  const [view, setView] = useState<ChronicleView | null>(null);
  const [notes, setNotes] = useState<Notes>({});
  /** The latest notes, whichever render a save comes from; saves are chained so the last one wins. */
  const latestNotes = useRef<Notes>({});
  const savingNotes = useRef<Promise<void>>(Promise.resolve());
  const [status, setStatus] = useState<string | null>(null);
  /** An update that writes, or waits for the game to close: the screen shows it and offers Stop. */
  const [isRunning, setIsRunning] = useState(false);
  /** A copy of the saves only: the screen stays as it is, and an update asked meanwhile runs next. */
  const [isCopying, setIsCopying] = useState(false);
  const runningMode = useRef<RunMode | null>(null);
  /** True once the model is writing: the chronicle is then hidden behind the work screen. */
  const [isWriting, setIsWriting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  /** An update asked while the app's own, or a copy, was running (opening, game closed, icon): it runs next. */
  const [pending, setPending] = useState<Pending | null>(null);
  /** Same for what a correction has rewritten. It runs first: an update then finds it done. */
  const [isCorrectionPending, setIsCorrectionPending] = useState(false);
  const isPending = pending !== null || isCorrectionPending;
  const [isSavingCorrection, setIsSavingCorrection] = useState(false);
  /** Times Stop was pressed: a correction being saved meanwhile has nothing rewritten after it. */
  const stopCount = useRef(0);
  /** What runs follows a correction, which Stop keeps. */
  const [isCorrecting, setIsCorrecting] = useState(false);
  /** Corrections being typed, by episode: the work screen of an update takes the cards away. */
  const [correctionDrafts, setCorrectionDrafts] = useState<Record<string, CorrectionDraft | undefined>>({});
  const isOtherRunning = useRef(otherUpdate !== null);
  const [error, setError] = useState<unknown>(null);
  const [confirmFull, setConfirmFull] = useState(false);
  /** Episodes the user opened or closed; the others follow the default (only the latest open). */
  const [toggledEpisodes, setToggledEpisodes] = useState<Record<string, boolean>>({});
  /** Same for chapters: by default only the latest one is open. */
  const [toggledChapters, setToggledChapters] = useState<Record<number, boolean>>({});
  const [query, setQuery] = useState("");
  /**
   * Episodes and chapters opened or closed during the current search, apart from the
   * choices above so clearing the search brings the page back as it was. Reset at each
   * change of the query: every result starts open.
   */
  const [searchToggles, setSearchToggles] = useState<{ episodes: Record<string, boolean>; chapters: Record<number, boolean> }>(
    { episodes: {}, chapters: {} },
  );
  const started = useRef(false);
  /** The party's name, for the notifications; known once its saves are read. */
  const partyName = useRef("");
  const controller = useRef<AbortController | null>(null);
  /** The player's own changes to the stored texts, one after the other; an update waits for them. */
  const changingTexts = useRef<Promise<unknown>>(Promise.resolve());
  const heading = useRef<HTMLHeadingElement>(null);
  /** Safe choice of the confirmation: it gets the focus when the dialog opens. */
  const cancelFull = useRef<HTMLButtonElement>(null);
  /** Task changes, announced apart from the update progress shown on screen. */
  const [announcement, setAnnouncement] = useState("");
  const showError = useCallback((e: unknown) => setError(e), []);
  const todos = useTodos(io, game.id, characterId, setAnnouncement, showError);
  const loadTodos = todos.load;
  const dismissed = useDismissedThreads(io, game.id, characterId, showError);
  const { load: loadDismissed, reload: reloadDismissed } = dismissed;

  const hasUnreadable = view?.episodes.some((ep) => ep.isUnreadable) ?? false;
  /**
   * What "Mettre à jour" would write, whatever the setting (turning it on writes nothing by
   * itself); left out while an update runs or waits.
   */
  const toWrite = view && !isRunning && !isPending ? countEpisodesToWrite(view.episodes) : 0;
  const toWriteText = toWrite > 0 ? t.chronicle.toWrite(toWrite) : "";

  // Waiting counts as busy: the app's next update must not start before this one.
  useEffect(
    () => onBusyChange(isRunning || isCopying || isPending || isSavingCorrection),
    [isRunning, isCopying, isPending, isSavingCorrection, onBusyChange],
  );

  useEffect(() => {
    isOtherRunning.current = otherUpdate !== null;
  }, [otherUpdate]);

  useEffect(() => () => onProgress(null), [onProgress]);

  /** The view of the latest render, for the note saves chained below. */
  const latestView = useRef<ChronicleView | null>(null);
  useEffect(() => {
    latestView.current = view;
    if (view) partyName.current = view.character.name;
  }, [view]);

  useEffect(() => {
    if (hasUnreadable) setAnnouncement(t.chronicle.unreadable);
  }, [hasUnreadable, t]);

  // After opening, a copy or a note edited: the count is said, the visible line being hidden from screen readers.
  useEffect(() => {
    if (toWriteText) setAnnouncement(toWriteText);
  }, [toWriteText]);

  /** An update asked while the app's own runs: it says why nothing happens yet. */
  const waitingText = isPending && otherUpdate !== null ? t.chronicle.waitingOther(otherUpdate) : "";
  useEffect(() => {
    if (!waitingText) return;
    setAnnouncement(waitingText);
    return () => {
      setAnnouncement((current) => current === waitingText ? "" : current);
    };
  }, [waitingText]);

  // The buttons that had focus vanish while writing: give keyboard users a landmark back.
  useEffect(() => {
    if (!isRunning && (document.activeElement === document.body || document.activeElement === null)) {
      heading.current?.focus();
    }
  }, [isRunning]);

  /** A model on this PC would slow down the running game: an automatic update waits for it to close. */
  const mustWaitForGame = useCallback(async () => {
    if (!isLocalWriter(writer) || !io.isProcessRunning || !game.processNames?.length) return false;
    try {
      return await io.isProcessRunning(game.processNames);
    } catch {
      return false; // not known: as with every other service
    }
  }, [io, game, writer]);

  const runUpdate = useCallback(
    async (full: boolean, mode: RunMode = "write") => {
      const isCorrection = mode === "correction";
      // One update at a time. The game closing meanwhile ("auto" or "copy": its last saves
      // came after this update's backup), texts asked during a copy or after a correction,
      // which write no episode, and anything asked while the app's own update runs come next,
      // as asked.
      const isCopy = mode === "copy";
      const canWait = mode !== "write" || runningMode.current === "copy" || runningMode.current === "correction";
      if (controller.current && !canWait) return;
      if (controller.current || isOtherRunning.current) {
        if (isCorrection) return setIsCorrectionPending(true);
        return setPending((current) => mergePending(current, full, mode));
      }
      const abort = new AbortController();
      controller.current = abort;
      runningMode.current = mode;
      setIsRunning(!isCopy);
      setIsCopying(isCopy);
      setIsCorrecting(isCorrection);
      if (isCorrection) setIsCorrectionPending(false);
      else setPending(null);
      setError(null);
      // A copy writes nothing: no notification, and the screen says nothing once it is done.
      const notice = isCopy
        ? null
        : startNotice({ gameId: game.id, gameName: game.name, characterId, partyName: partyName.current });
      try {
        // What it writes starts from the stored chronicle: a change being saved must be in it.
        await changingTexts.current;
        const isWaiting = mode === "auto" && (await mustWaitForGame());
        const next = await updateChronicle(io, game, characterId, {
          full,
          isBackupOnly: isCopy || isWaiting,
          isCorrectionOnly: isCorrection,
          writer,
          language: writingLanguage,
          signal: abort.signal,
          onProgress: (p) => {
            if (isCopy) return void (p.step === "backup" && setStatus(progressLabel(p, t)));
            onProgress({ kind: "progress", game: game.name, progress: p });
            notice?.progress(p);
            setStatus(progressLabel(p, t));
            setIsWriting(p.step === "episode" || p.step === "chapter" || p.step === "status");
          },
        });
        setView(next);
      } catch (e) {
        if (e instanceof UpdateCancelled) {
          notice?.cancelled();
          setStatus(isCorrection ? t.chronicle.correctionStopped : errorText(t, e));
          await loadView(io, game, characterId, writingLanguage).then(setView, showError);
        } else {
          notice?.failed(e);
          setError(e);
          setStatus(null);
        }
      } finally {
        // Also after a failure: "Statut" may have been written before it.
        if (!isCopy) await reloadDismissed();
        // A copy has nothing to stop or restore: the screen says nothing once it is over.
        if (isCopy) setStatus(null);
        controller.current = null;
        runningMode.current = null;
        onProgress(null);
        setIsRunning(false);
        setIsCopying(false);
        setIsCorrecting(false);
        setIsWriting(false);
        setIsStopping(false);
      }
    },
    [io, game, characterId, writer, writingLanguage, t, onProgress, startNotice, mustWaitForGame, reloadDismissed, showError],
  );

  const stop = useCallback(() => {
    stopCount.current++;
    setPending(null);
    setIsCorrectionPending(false);
    if (!controller.current) return;
    setIsStopping(true);
    setStatus(t.chronicle.stopping);
    controller.current.abort();
  }, [t]);

  useEffect(() => {
    onHandle({
      gameId: game.id,
      characterId,
      update: () => void runUpdate(false),
      // Its last session is written right away, or its saves only copied when it is written on demand.
      // Queued rather than run from here: the app's own update may have started since the last render.
      gameClosed: () => setPending((current) => mergePending(current, false, isAutoUpdate ? "auto" : "copy")),
      isBusy: () => controller.current !== null,
      stop,
    });
    return () => onHandle(null);
  }, [game.id, characterId, isAutoUpdate, runUpdate, stop, onHandle]);

  // The app's own update, or the copy, is over: the one that waited runs now.
  useEffect(() => {
    if (otherUpdate !== null || isRunning || isCopying) return;
    if (isCorrectionPending) void runUpdate(false, "correction");
    else if (pending) void runUpdate(pending.full, pending.mode);
  }, [pending, isCorrectionPending, otherUpdate, isRunning, isCopying, runUpdate]);

  useEffect(() => {
    if (started.current) return; // StrictMode runs effects twice in development
    started.current = true;
    loadView(io, game, characterId, writingLanguage)
      .then((v) => {
        partyName.current = v.character.name;
        setView(v);
        latestNotes.current = v.notes;
        setNotes(v.notes);
        loadTodos(v.todos);
        loadDismissed(v.dismissed);
        // Written on demand: the saves are copied all the same, so none is lost meanwhile. Queued
        // rather than run from here: nothing starts once the screen is left, where it could not be stopped.
        setPending((current) => mergePending(current, false, isAutoUpdate ? "auto" : "copy"));
      })
      .catch(showError);
  }, [io, game, characterId, writingLanguage, isAutoUpdate, loadTodos, loadDismissed, showError]);

  /** An update is writing the texts, which a copy of the saves does not. */
  const areTextsHeld = () => controller.current !== null && runningMode.current !== "copy";

  /** Runs a change of the stored texts after those before it. */
  const changeTexts = <T,>(change: () => Promise<T>): Promise<T> => {
    const changed = changingTexts.current.then(change);
    changingTexts.current = changed.catch(() => {}); // told by the caller
    return changed;
  };

  const restoreVersion = async (episode: EpisodeView, index: number) => {
    if (areTextsHeld()) return;
    try {
      const next = await changeTexts(() => restoreEpisodeVersion(io, game.id, characterId, episode, index));
      setView((current) => current && withChronicle(current, next));
      setAnnouncement(t.versions.restored(episode.number));
    } catch (e) {
      showError(e);
    }
  };

  const setCorrectionDraft = (episodeId: string, draft: CorrectionDraft | undefined) =>
    setCorrectionDrafts((prev) => ({ ...prev, [episodeId]: draft }));

  /** Saved first, so nothing the writing service does can lose it; then the texts told from it. */
  const saveCorrection = async (episode: EpisodeView, draft: CorrectionDraft) => {
    // An update took the texts since the form was last shown: what is typed stays there.
    if (areTextsHeld()) return;
    const stopsBefore = stopCount.current;
    setIsSavingCorrection(true);
    try {
      const next = await changeTexts(() => correctEpisode(io, game.id, characterId, episode.id, draft));
      // Typed on while it was being saved: the form stays, with what is not saved yet.
      setCorrectionDrafts((prev) => (prev[episode.id] === draft ? { ...prev, [episode.id]: undefined } : prev));
      if (!next) return;
      setView((current) => current && withChronicle(current, next));
      setAnnouncement(t.episode.corrected(episode.number));
      // Queued rather than run from here: nothing starts once the screen is left.
      if (stopCount.current === stopsBefore) setIsCorrectionPending(true);
    } catch (e) {
      showError(e);
    } finally {
      setIsSavingCorrection(false);
    }
  };

  const exportChronicle = async () => {
    if (!view || !io.saveMarkdownAs) return;
    try {
      const markdown = chronicleMarkdown({ ...view, notes, dismissed: dismissed.list }, game.name, t, language);
      const path = await io.saveMarkdownAs(exportFileName(view.character.name), markdown);
      if (path) setStatus(t.chronicle.exported(path));
    } catch (e) {
      showError(e);
    }
  };

  const changeNote = (episodeId: string, text: string) => {
    const next = { ...latestNotes.current, [episodeId]: text };
    latestNotes.current = next;
    setNotes(next);
    savingNotes.current = savingNotes.current
      .then(() => saveNotes(io, game.id, characterId, next))
      // The note is part of the episode's material: it may now need writing again.
      .then(async () => {
        const ep = latestView.current?.episodes.find((e) => e.id === episodeId);
        if (!ep) return;
        const { sourceHash, isMaterialNew } = await withEpisodeNote(ep, text);
        setView((current) => current && {
          ...current,
          episodes: current.episodes.map((e) =>
            e.id === episodeId && !(e.isUnreadable && e.text) ? withText({ ...e, sourceHash, isMaterialNew }, e.text) : e,
          ),
        });
      })
      .catch(showError);
    return savingNotes.current;
  };

  const errorMessage = error !== null && (
    <>
      <p className="error" role="alert">{errorText(t, error)}</p>
      {isServiceError(error) && (
        <button className="link" onClick={(e) => onOpenDiagnostics(e.currentTarget)}>{t.diagnostics.open}</button>
      )}
    </>
  );

  if (!view) {
    return errorMessage || <Loading text={t.common.readingSaves} />;
  }
  const { character, chronicle } = view;
  const latestFirst = [...view.episodes].reverse();
  const episodeChoices: EpisodeChoice[] = view.episodes.map((ep) => ({
    id: ep.id,
    number: ep.number,
    title: ep.text?.title ?? t.chronicle.untitledInline,
    language: ep.text && (ep.text.language ?? LEGACY_WRITING_LANGUAGE),
  }));
  const latestEpisodeId = view.episodes[view.episodes.length - 1]?.id;
  const isInTodos = (text: string) => todos.todos.some((todo) => todo.text === text.trim());
  /** Ticking off a task copied from "Statut" removes its thread there; reopening it undoes that. */
  const todoControls: TodoControls = {
    ...todos,
    setDone: (todo, isDone) => {
      todos.setDone(todo, isDone);
      if (!isDone) return dismissed.restoreByTask(todo.text);
      const shown = chronicle.status ? visibleThreads(chronicle.status, dismissed.list) : [];
      const thread = shown.find(({ text }) => text === todo.text);
      if (thread) dismissed.dismiss(thread, true);
    },
  };
  const chapters = groupChapters(view.episodes);
  const latestChapter = chapters[chapters.length - 1]?.number;

  // Search: whole story (titles, texts, places, notes, chapter summaries).
  const words = queryWords(query);
  const isSearching = words.length > 0;
  const matchingEpisodes = new Set(
    isSearching
      ? view.episodes
          .filter((ep) => matchesAll([ep.text?.title, ep.text?.summary, ...ep.locations, notes[ep.id]], words))
          .map((ep) => ep.id)
      : [],
  );
  const matchingChapters = new Set(
    isSearching
      ? chapters
          .filter((c) => matchesAll([chronicle.chapters?.[c.number]?.title, chronicle.chapters?.[c.number]?.summary], words))
          .map((c) => c.number)
      : [],
  );
  const resultCount = matchingEpisodes.size + (chapters.length > 1 ? matchingChapters.size : 0);
  const resultText = !isSearching ? "" : resultCount > 0 ? t.search.count(resultCount) : t.search.none(query.trim());
  const hasMatchingEpisode = (chapter: (typeof chapters)[number]) =>
    chapter.episodes.some((ep) => matchingEpisodes.has(ep.id));
  const changeQuery = (next: string) => {
    setQuery(next);
    setSearchToggles({ episodes: {}, chapters: {} });
  };

  const isEpisodeOpen = (id: string) =>
    isSearching ? (searchToggles.episodes[id] ?? true) : (toggledEpisodes[id] ?? id === latestEpisodeId);
  const toggleEpisode = (id: string) => {
    const isOpen = !isEpisodeOpen(id);
    if (isSearching) setSearchToggles((prev) => ({ ...prev, episodes: { ...prev.episodes, [id]: isOpen } }));
    else setToggledEpisodes((prev) => ({ ...prev, [id]: isOpen }));
  };
  const isChapterOpen = (chapter: (typeof chapters)[number]) =>
    isSearching
      ? (searchToggles.chapters[chapter.number] ?? hasMatchingEpisode(chapter))
      : (toggledChapters[chapter.number] ?? chapter.number === latestChapter);
  const toggleChapter = (chapter: (typeof chapters)[number]) => {
    const isOpen = !isChapterOpen(chapter);
    if (isSearching) setSearchToggles((prev) => ({ ...prev, chapters: { ...prev.chapters, [chapter.number]: isOpen } }));
    else setToggledChapters((prev) => ({ ...prev, [chapter.number]: isOpen }));
  };

  /**
   * Links from the table of contents, the quests and the tasks: the search is cleared (the
   * target may be filtered out), the target opened, then focused. Rendered at once: the
   * heading must be visible before it can take the focus.
   */
  const goToEpisode = (number: number) => {
    const ep = view.episodes.find((e) => e.number === number);
    flushSync(() => {
      changeQuery("");
      if (ep) setToggledEpisodes((prev) => ({ ...prev, [ep.id]: true }));
      setToggledChapters((prev) => ({ ...prev, [chapterOf(number)]: true }));
    });
    document.getElementById(`episode-${number}`)?.focus();
  };
  const goToChapter = (number: number) => {
    flushSync(() => {
      changeQuery("");
      setToggledChapters((prev) => ({ ...prev, [number]: true }));
    });
    document.getElementById(`chapter-${number}`)?.focus();
  };
  const episodeCard = (ep: EpisodeView, headingLevel: 3 | 4) => (
    <EpisodeCard
      key={ep.id}
      episode={ep}
      note={notes[ep.id] ?? ""}
      isLocked={isRunning}
      onNoteChange={(text) => changeNote(ep.id, text)}
      todos={todos.todos.filter((todo) => todo.episodeId === ep.id)}
      todoControls={todoControls}
      episodes={episodeChoices}
      isOpen={isEpisodeOpen(ep.id)}
      onToggle={() => toggleEpisode(ep.id)}
      versions={chronicle.history?.[ep.id] ?? []}
      onRestoreVersion={(index) => restoreVersion(ep, index)}
      correctionDraft={correctionDrafts[ep.id]}
      onCorrectionDraftChange={(draft) => setCorrectionDraft(ep.id, draft)}
      onCorrect={(draft) => void saveCorrection(ep, draft)}
      headingLevel={headingLevel}
      isHidden={isSearching && !matchingEpisodes.has(ep.id)}
      searchWords={words}
    />
  );
  const lastWritten = lastWrittenMs(chronicle);
  /** Null without a journal: the quest panel is left out. */
  const quests = activeQuests(view.episodes);
  const keptCount = view.episodes.filter((ep) => !ep.isUnreadable && isKeptCorrection(ep)).length;
  /** What "Tout régénérer" has written: the episodes, the complete chapters and "Statut". */
  const textCount = view.episodes.filter((ep) => !ep.isUnreadable).length - keptCount + chapters.filter((c) => c.isComplete).length + 1;
  const layoutClass = isWriting ? undefined : "chronicle-layout";

  return (
    <section className={layoutClass}>
      {/* Always mounted so screen readers announce every progress change. */}
      <p className="sr-only" role="status" aria-live="polite">{status}</p>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
      <div className="chronicle-top">
        <header className="chronicle-header">
          <div>
            <h1 ref={heading} tabIndex={-1}>{character.name}</h1>
            <p className="muted meta">
              {game.name} ·{" "}
              {t.chronicle.characterMeta(character.level, character.location, formatDateTime(character.lastPlayedMs, language))}
            </p>
            {lastWritten !== null && (
              <p className="muted meta">{t.chronicle.lastWritten(formatDateTime(lastWritten, language))}</p>
            )}
          </div>
          <div className="actions">
            {isWriting ? null : isRunning ? (
              // aria-disabled rather than disabled: the button just pressed keeps the focus. The key: without it,
              // React would turn this button into "Update", and pressing it twice would start one.
              <button key="stop" className="danger" aria-disabled={isStopping} onClick={isStopping ? undefined : stop}>
                {t.chronicle.stop}
              </button>
            ) : (
              <>
                {/* Never disabled, which would drop the focus when an update of the app's own
                    starts: asked meanwhile, the update waits for it (`pending`). */}
                <button onClick={() => runUpdate(false)}>{t.chronicle.update}</button>
                <button className="ghost" aria-haspopup="dialog" onClick={() => setConfirmFull(true)}>
                  {t.chronicle.regenerate}
                </button>
                {io.saveMarkdownAs && (
                  <IconButton
                    icon={FileDown}
                    label={t.chronicle.export}
                    name={t.chronicle.exportAria}
                    aria-haspopup="dialog"
                    onClick={exportChronicle}
                  />
                )}
                <IconButton
                  icon={SlidersHorizontal}
                  label={t.characters.gameSettings}
                  name={t.games.settingsAria(game.name)}
                  onClick={(e) => onOpenGameSettings(e.currentTarget)}
                />
              </>
            )}
          </div>
        </header>
        {!isWriting && <GameArt io={io} game={game} name={game.name} kind="hero" />}
        <Modal
          isOpen={confirmFull}
          onClose={() => setConfirmFull(false)}
          titleId="regenerate-title"
          descriptionId="regenerate-warning"
          initialFocus={cancelFull}
          isAlert
        >
          <h2 id="regenerate-title">{t.chronicle.regenerateTitle}</h2>
          <div id="regenerate-warning">
            <p>{t.chronicle.regenerateWarning}</p>
            {keptCount > 0 && <p>{t.chronicle.regenerateKept(keptCount)}</p>}
            {dismissedThreads(dismissed.list).length > 0 && <p>{t.chronicle.regenerateRemovedThreads}</p>}
            <p>{t.chronicle.regenerateCount(textCount, writerName(writer), isServer(writer) && !isLocalWriter(writer))}</p>
          </div>
          <div className="actions">
            <button ref={cancelFull} className="ghost" onClick={() => setConfirmFull(false)}>{t.common.cancel}</button>
            <button
              className="danger"
              onClick={() => {
                setConfirmFull(false);
                runUpdate(true);
              }}
            >
              {t.chronicle.confirm}
            </button>
          </div>
        </Modal>
        {errorMessage}
        {status && !isWriting && <p className="status" aria-hidden="true">{status}</p>}
        {hasUnreadable && !isWriting && (
          <>
            <p className="status">{t.chronicle.unreadable}</p>
            <button className="link" onClick={(e) => onOpenDiagnostics(e.currentTarget)}>{t.diagnostics.open}</button>
          </>
        )}
        {isAutoUpdate && isGameRunning && !isRunning && <p className="status">{t.chronicle.gameRunning(game.name)}</p>}
        {toWriteText && <p className="status" aria-hidden="true">{toWriteText}</p>}
        {waitingText && <p className="status" aria-hidden="true">{waitingText}</p>}
      </div>

      {isWriting ? (
        <article className="card wip" aria-busy="true">
          <BookLoader isLarge />
          <h2 className="wip-title">{t.chronicle.writingTitle}</h2>
          <p aria-hidden="true">{status}</p>
          <p className="muted">{isCorrecting ? t.chronicle.writingHelpCorrection : t.chronicle.writingHelp}</p>
          {/* Focus moves here: the button the user pressed has just disappeared. */}
          <button className="danger" aria-disabled={isStopping} onClick={isStopping ? undefined : stop} autoFocus>
            {isStopping ? t.chronicle.stoppingShort : t.chronicle.stop}
          </button>
        </article>
      ) : (
        <>
          {/* Sidebar, then the story: the order keyboard and screen reader users meet them
              in, also when the sidebar goes above "Statut" on a narrow window. */}
          <div className="chronicle-sidebar">
            <SearchField
              id="chronicle-search"
              label={t.search.label}
              help={t.search.help}
              query={query}
              onChange={changeQuery}
              resultText={resultText}
            />
            <TableOfContents
              chapters={chapters}
              chapterTexts={chronicle.chapters}
              episodes={episodeChoices}
              onGoToChapter={goToChapter}
              onGoToEpisode={goToEpisode}
            />
            {quests && <QuestPanel quests={quests} episodes={episodeChoices} onGoToEpisode={goToEpisode} />}
          </div>

          <div className="chronicle-main">
            {/* Hidden rather than unmounted during a search: a task being typed is kept. */}
            <div className="chronicle-lead" hidden={isSearching}>
              <StatusCard
                status={chronicle.status}
                dismissed={dismissed}
                isInTodos={isInTodos}
                onAddTodo={(thread) => todos.add(thread, latestEpisodeId)}
                announce={setAnnouncement}
              />
            </div>

            <div className="chronicle-rest">
              <div hidden={isSearching}>
                <TodoSection controls={todoControls} episodes={episodeChoices} onGoToEpisode={goToEpisode} />
                {hasJourney(view.episodes) && (
                  <JourneySection episodes={view.episodes} choices={episodeChoices} onGoToEpisode={goToEpisode} />
                )}
              </div>

              {isSearching ? (
                <>
                  <h2 className="section-title">{t.search.resultsTitle}</h2>
                  {/* Read out by the search field once typing pauses. */}
                  <p className="muted" aria-hidden="true">{resultText}</p>
                </>
              ) : (
                <h2 className="section-title">
                  {t.chronicle.episodes} <span className="muted">{t.chronicle.episodesOrder}</span>
                </h2>
              )}
              {chapters.length > 1
                ? [...chapters].reverse().map((chapter) => (
                    <ChapterSection
                      key={chapter.number}
                      chapter={chapter}
                      text={chronicle.chapters?.[chapter.number]}
                      isOpen={isChapterOpen(chapter)}
                      onToggle={() => toggleChapter(chapter)}
                      isHidden={isSearching && !matchingChapters.has(chapter.number) && !hasMatchingEpisode(chapter)}
                      searchWords={words}
                    >
                      {[...chapter.episodes].reverse().map((ep) => episodeCard(ep, 4))}
                    </ChapterSection>
                  ))
                : latestFirst.map((ep) => episodeCard(ep, 3))}

              {latestFirst.length === 0 && <p className="muted">{t.chronicle.noSessions}</p>}

              {view.orphanNotes.length > 0 && (
                <article className="card" hidden={isSearching}>
                  <h2>{t.chronicle.orphanNotes}</h2>
                  <p className="muted">{t.chronicle.orphanNotesHelp}</p>
                  {view.orphanNotes.map(([id, text]) => <p key={id} className="note-orphan">{text}</p>)}
                </article>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
