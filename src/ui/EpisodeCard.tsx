import { ListPlus, NotebookPen, Pencil } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EpisodeView } from "../core/chronicle";
import { LEGACY_WRITING_LANGUAGE } from "../core/language";
import type { Todo } from "../core/todos";
import { isPlayerText, type CorrectionDraft, type EpisodeVersion } from "../core/history";
import type { StoredEpisode } from "../core/store";
import { episodePlaytimeSec } from "../core/timeline";
import { CollapsibleHeading } from "./CollapsibleHeading";
import { EpisodeEditor } from "./EpisodeEditor";
import { EpisodeVersions } from "./EpisodeVersions";
import { Highlighted } from "./Highlighted";
import { formatDate, formatDateTime, formatDuration, type Messages } from "./i18n";
import { useI18n } from "./i18n/context";
import { IconButton } from "./IconButton";
import { TodoForm } from "./TodoForm";
import { TodoList } from "./TodoList";
import type { EpisodeChoice, TodoControls } from "./useTodos";

const NOTE_SAVE_DELAY_MS = 800;

/** When the text was written, and whether the player had a hand in it. */
function writtenLine(text: StoredEpisode, date: string, t: Messages): string {
  if (isPlayerText(text)) return t.episode.correctedAt(date);
  return text.correction ? t.episode.writtenFromCorrectionAt(date) : t.episode.writtenAt(date);
}

interface Props {
  episode: EpisodeView;
  note: string;
  /** While an update runs, the note can't be opened. */
  isLocked: boolean;
  onNoteChange: (text: string) => Promise<unknown>;
  /** Tasks linked to this episode, in the order they were added. */
  todos: Todo[];
  todoControls: TodoControls;
  episodes: EpisodeChoice[];
  /** Collapsed cards keep their heading and dates; the rest stays mounted but hidden. */
  isOpen: boolean;
  onToggle: () => void;
  /** Earlier texts of the episode, newest first. */
  versions: EpisodeVersion[];
  onRestoreVersion: (index: number) => void;
  /** The player's text being typed; kept by the screen, since an update takes the card away. */
  correctionDraft?: CorrectionDraft;
  /** Undefined closes the form. */
  onCorrectionDraftChange: (draft: CorrectionDraft | undefined) => void;
  onCorrect: (draft: CorrectionDraft) => void;
  /** 4 inside a chapter, whose heading is an h3. */
  headingLevel?: 3 | 4;
  /** Left out of the current search (hidden, not unmounted: a note being typed is kept). */
  isHidden?: boolean;
  /** Words of the current search, marked in the title, the places and the text. */
  searchWords?: string[];
}

export function EpisodeCard({
  episode: ep,
  note,
  isLocked,
  onNoteChange,
  todos,
  todoControls,
  episodes,
  isOpen,
  onToggle,
  versions,
  onRestoreVersion,
  correctionDraft,
  onCorrectionDraftChange,
  onCorrect,
  headingLevel = 3,
  isHidden = false,
  searchWords = [],
}: Props) {
  const TasksHeading = headingLevel === 3 ? "h4" : "h5";
  const { language, t } = useI18n();
  const [draft, setDraft] = useState(note);
  const [isEditing, setIsEditing] = useState(note !== "");
  /** Focus jumps into the note only when the user asked for it, never on page load. */
  const [isOpenedByUser, setIsOpenedByUser] = useState(false);
  const headingId = `episode-${ep.number}`;
  const panelId = `${headingId}-content`;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** What is typed and not saved yet. */
  const unsavedNote = useRef<string | null>(null);
  const latestOnNoteChange = useRef(onNoteChange);
  const [isAddingTodo, setIsAddingTodo] = useState(false);
  const addTodoButton = useRef<HTMLButtonElement>(null);
  /** Set when the task form closes: its button comes back and takes the focus. */
  const shouldFocusAddTodo = useRef(false);
  const isCorrecting = correctionDraft !== undefined;
  const editButton = useRef<HTMLButtonElement>(null);
  /** Whether the user opened the form on this very card: it takes the focus, and gives it back. */
  const [isEditorOpenedByUser, setIsEditorOpenedByUser] = useState(false);
  const wasCorrecting = useRef(isCorrecting);

  useEffect(() => {
    latestOnNoteChange.current = onNoteChange;
  });

  const saveNote = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (unsavedNote.current === null) return;
    const text = unsavedNote.current;
    unsavedNote.current = null;
    void latestOnNoteChange.current(text);
  }, []);

  // The card goes away while a note is typed when an update starts writing on its own.
  useEffect(() => saveNote, [saveNote]);

  useEffect(() => {
    if (isAddingTodo || !shouldFocusAddTodo.current) return;
    shouldFocusAddTodo.current = false;
    addTodoButton.current?.focus();
  }, [isAddingTodo]);

  useEffect(() => {
    // The form closes: its button comes back and takes the focus.
    if (wasCorrecting.current && !isCorrecting) editButton.current?.focus();
    wasCorrecting.current = isCorrecting;
  }, [isCorrecting]);

  const closeTodoForm = () => {
    shouldFocusAddTodo.current = true;
    setIsAddingTodo(false);
  };

  const edit = (text: string) => {
    setDraft(text);
    unsavedNote.current = text;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(saveNote, NOTE_SAVE_DELAY_MS);
  };

  const playtimeSec = episodePlaytimeSec(ep);
  const textLanguage = ep.text?.language ?? LEGACY_WRITING_LANGUAGE;

  return (
    <article className="card episode" aria-labelledby={headingId} hidden={isHidden}>
      {/* Focusable so task links can bring keyboard users here. */}
      <CollapsibleHeading level={headingLevel} id={headingId} tabIndex={-1} isOpen={isOpen} onToggle={onToggle} panelId={panelId}>
        <span className="episode-number">{t.episode.number(ep.number)}<span className="sr-only"> :</span></span>
        {ep.text ? <span lang={textLanguage}><Highlighted text={ep.text.title} words={searchWords} /></span> : t.episode.untitled}
        {ep.text && ep.isOutdated && <span className="badge">{t.episode.outdated}</span>}
      </CollapsibleHeading>
      <p className="muted meta">
        {formatDate(ep.endRealMs, language)}
        {playtimeSec !== undefined && ` · ${t.episode.playtime(formatDuration(playtimeSec, t))}`}
        {ep.levelEnd !== undefined && ` · ${t.episode.levels(ep.levelStart ?? ep.levelEnd, ep.levelEnd)}`}
        {/* Places without a name are left out; an episode may have none. */}
        {ep.locations.length > 0 && (
          <>
            {" · "}
            <span aria-hidden="true"><Highlighted text={ep.locations.join(" → ")} words={searchWords} /></span>
            <span className="sr-only">{t.episode.placesForScreenReader(ep.locations)}</span>
          </>
        )}
      </p>
      {/* Hidden rather than unmounted: a note being typed keeps its pending save. */}
      <div id={panelId} hidden={!isOpen}>
        {correctionDraft ? (
          <EpisodeEditor
            episodeNumber={ep.number}
            draft={correctionDraft}
            isLocked={isLocked}
            autoFocus={isEditorOpenedByUser}
            onChange={onCorrectionDraftChange}
            onSave={() => onCorrect(correctionDraft)}
            onCancel={() => onCorrectionDraftChange(undefined)}
          />
        ) : (
          ep.text && (
            <>
              <p className="summary" lang={textLanguage}><Highlighted text={ep.text.summary} words={searchWords} /></p>
              <p className="muted written-at">
                {writtenLine(ep.text, formatDateTime(Date.parse(ep.text.generatedAt), language), t)}
              </p>
            </>
          )
        )}

        {isEditing && (
          <label className="note">
            <span className="muted">{t.episode.noteLabel(ep.number)}</span>
            <textarea
              value={draft}
              onChange={(e) => edit(e.target.value)}
              onBlur={saveNote}
              rows={3}
              autoFocus={isOpenedByUser}
            />
          </label>
        )}

        {/* Stays mounted when empty so the list can still move focus out of it. */}
        <div className="episode-todos" hidden={todos.length === 0}>
          <TasksHeading>{t.episode.tasks}</TasksHeading>
          <TodoList
            todos={todos}
            controls={todoControls}
            episodes={episodes}
            showEpisode={false}
            onGoToEpisode={() => {}}
            onEmpty={() => addTodoButton.current?.focus()}
          />
        </div>

        {isAddingTodo && (
          <TodoForm
            label={t.episode.newTask(ep.number)}
            submitLabel={t.episode.add}
            submitAriaLabel={t.episode.addTaskSubmitAria(ep.number)}
            initialEpisodeId={ep.id}
            autoFocus
            onSubmit={(text) => {
              todoControls.add(text, ep.id);
              closeTodoForm();
            }}
            onCancel={closeTodoForm}
            cancelAriaLabel={t.episode.cancelTaskAria(ep.number)}
          />
        )}

        {((ep.text && !isCorrecting) || !isEditing || !isAddingTodo || versions.length > 0) && (
          <div className="card-links">
            {/* aria-disabled rather than disabled: an update may start by itself while a button has the focus. */}
            {ep.text && !isCorrecting && (
              <IconButton
                ref={editButton}
                icon={Pencil}
                label={t.episode.edit}
                name={t.episode.editAria(ep.number)}
                aria-disabled={isLocked}
                onClick={() => {
                  if (isLocked || !ep.text) return;
                  setIsEditorOpenedByUser(true);
                  const { title, summary, sourceHash, promptVersion, language } = ep.text;
                  onCorrectionDraftChange({ title, summary, source: { sourceHash, promptVersion, language } });
                }}
              />
            )}
            {!isEditing && (
              <IconButton
                icon={NotebookPen}
                label={t.episode.addNote}
                name={t.episode.addNoteAria(ep.number)}
                aria-disabled={isLocked}
                onClick={() => {
                  if (isLocked) return;
                  setIsOpenedByUser(true);
                  setIsEditing(true);
                }}
              />
            )}
            {!isAddingTodo && (
              <IconButton
                ref={addTodoButton}
                icon={ListPlus}
                label={t.episode.addTask}
                name={t.episode.addTaskAria(ep.number)}
                onClick={() => setIsAddingTodo(true)}
              />
            )}
            {versions.length > 0 && (
              <EpisodeVersions
                episodeNumber={ep.number}
                versions={versions}
                isLocked={isLocked}
                onRestore={onRestoreVersion}
              />
            )}
          </div>
        )}
      </div>
    </article>
  );
}
