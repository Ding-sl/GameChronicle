import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Todo } from "../core/todos";
import { useI18n } from "./i18n/context";
import { IconButton } from "./IconButton";
import { TodoForm } from "./TodoForm";
import type { EpisodeChoice, TodoControls } from "./useTodos";

interface Shared {
  episodes: EpisodeChoice[];
  /** False inside an episode card, where the link would point to the card itself. */
  showEpisode: boolean;
  onGoToEpisode: (number: number) => void;
}

interface ListProps extends Shared {
  todos: Todo[];
  controls: TodoControls;
  /** Where focus goes when the last task leaves this list. */
  onEmpty: () => void;
}

/**
 * A list of tasks. When the focused task leaves the list (ticked off, deleted, moved to
 * another episode), focus moves to the next task so keyboard users keep their place.
 */
export function TodoList({ todos, controls, onEmpty, ...shared }: ListProps) {
  const scope = useId();
  const leaving = useRef<{ id: string; index: number } | null>(null);
  const checkboxId = (todo: Todo) => `${scope}-${todo.id}`;

  useEffect(() => {
    const left = leaving.current;
    if (!left) return;
    leaving.current = null;
    if (todos.some((todo) => todo.id === left.id)) return; // still here: the item keeps its own focus
    const next = todos[Math.min(left.index, todos.length - 1)];
    if (next) document.getElementById(checkboxId(next))?.focus();
    else onEmpty();
  });

  const track = (todo: Todo) => {
    leaving.current = { id: todo.id, index: todos.indexOf(todo) };
  };
  const tracked: TodoControls = {
    ...controls,
    setDone: (todo, isDone) => {
      track(todo);
      controls.setDone(todo, isDone);
    },
    edit: (todo, text, episodeId) => {
      track(todo);
      controls.edit(todo, text, episodeId);
    },
    remove: (todo) => {
      track(todo);
      controls.remove(todo);
    },
  };

  if (todos.length === 0) return null;
  return (
    <ul className="todos">
      {todos.map((todo) => (
        <TodoItem key={todo.id} todo={todo} checkboxId={checkboxId(todo)} controls={tracked} {...shared} />
      ))}
    </ul>
  );
}

interface ItemProps extends Shared {
  todo: Todo;
  checkboxId: string;
  controls: TodoControls;
}

type Mode = "view" | "edit" | "confirm-delete";

function TodoItem({ todo, checkboxId, controls, episodes, showEpisode, onGoToEpisode }: ItemProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>("view");
  /** Button to focus once back in view mode (it is not mounted while editing). */
  const returnTo = useRef<"edit" | "delete" | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (mode !== "view" || !returnTo.current) return;
    (returnTo.current === "edit" ? editButton : deleteButton).current?.focus();
    returnTo.current = null;
  }, [mode]);

  const backToView = (button: "edit" | "delete") => {
    returnTo.current = button;
    setMode("view");
  };

  if (mode === "edit") {
    return (
      <li className="todo">
        <TodoForm
          label={t.todos.editLabel}
          submitLabel={t.common.save}
          submitAriaLabel={t.todos.saveAria}
          episodes={episodes}
          initialText={todo.text}
          initialEpisodeId={todo.episodeId}
          autoFocus
          onSubmit={(text, episodeId) => {
            controls.edit(todo, text, episodeId);
            backToView("edit");
          }}
          onCancel={() => backToView("edit")}
          cancelAriaLabel={t.todos.cancelEditAria}
        />
      </li>
    );
  }

  const episode = todo.episodeId ? episodes.find((ep) => ep.id === todo.episodeId) : undefined;
  return (
    <li className={todo.doneAt ? "todo is-done" : "todo"}>
      <div className="todo-main">
        <input
          type="checkbox"
          id={checkboxId}
          checked={Boolean(todo.doneAt)}
          onChange={(e) => controls.setDone(todo, e.target.checked)}
        />
        <label htmlFor={checkboxId}>{todo.text}</label>
      </div>
      <div className="todo-meta">
        {showEpisode && todo.episodeId && (
          episode ? (
            <button
              className="link"
              onClick={() => onGoToEpisode(episode.number)}
              aria-label={t.todos.episodeLinkAria(episode.number)}
            >
              {t.todos.episodeLink(episode.number)}
            </button>
          ) : (
            <span className="muted">{t.todos.episodeMissingInline}</span>
          )
        )}
        {mode === "confirm-delete" ? (
          <span className="todo-confirm">
            <span className="muted">{t.todos.deleteQuestion}</span>
            <button
              className="danger"
              onClick={() => controls.remove(todo)}
              aria-label={t.todos.confirmDeleteAria(todo.text)}
              autoFocus
            >
              {t.todos.delete}
            </button>
            <button
              className="ghost"
              onClick={() => backToView("delete")}
              aria-label={t.todos.keepAria(todo.text)}
            >
              {t.todos.keep}
            </button>
          </span>
        ) : (
          <>
            <IconButton
              ref={editButton}
              icon={Pencil}
              label={t.todos.edit}
              name={t.todos.editAria(todo.text)}
              onClick={() => setMode("edit")}
            />
            <IconButton
              ref={deleteButton}
              icon={Trash2}
              isDanger
              label={t.todos.delete}
              name={t.todos.deleteAria(todo.text)}
              onClick={() => setMode("confirm-delete")}
            />
          </>
        )}
      </div>
    </li>
  );
}
