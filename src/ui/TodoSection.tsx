import { useRef, useState } from "react";
import { splitTodos } from "../core/todos";
import { CollapsibleHeading } from "./CollapsibleHeading";
import { useI18n } from "./i18n/context";
import { TodoForm } from "./TodoForm";
import { TodoList } from "./TodoList";
import type { EpisodeChoice, TodoControls } from "./useTodos";

interface Props {
  controls: TodoControls;
  /** Oldest first, like the timeline. */
  episodes: EpisodeChoice[];
  onGoToEpisode: (number: number) => void;
}

/**
 * "To do": open tasks, the form to add one (linked to the latest episode by default), done
 * tasks. Open by default; the user can collapse it.
 */
export function TodoSection({ controls, episodes, onGoToEpisode }: Props) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(true);
  const { open, done } = splitTodos(controls.todos);
  const shared = { controls, episodes, showEpisode: true, onGoToEpisode, onEmpty: () => input.current?.focus() };

  return (
    <section className="card todo-card" aria-labelledby="todo-heading">
      {/* The count stays in the title so a collapsed list still says how much is left. */}
      <CollapsibleHeading
        level={2}
        id="todo-heading"
        isOpen={isOpen}
        onToggle={() => setIsOpen(!isOpen)}
        panelId="todo-content"
      >
        {open.length > 0 ? t.todos.titleCount(open.length) : t.todos.title}
      </CollapsibleHeading>
      {/* Hidden rather than unmounted: a task being typed is kept. */}
      <div id="todo-content" hidden={!isOpen}>
        <TodoList todos={open} {...shared} />
        {open.length === 0 && <p className="muted">{t.todos.none}</p>}
        <TodoForm
          label={t.todos.newTask}
          submitLabel={t.todos.add}
          submitAriaLabel={t.todos.addAria}
          episodes={episodes}
          initialEpisodeId={episodes[episodes.length - 1]?.id}
          inputRef={input}
          onSubmit={controls.add}
        />
        {/* Stays mounted when empty so the list can still move focus out of it. */}
        <details className="todo-done" hidden={done.length === 0}>
          <summary>{t.todos.done(done.length)}</summary>
          <TodoList todos={done} {...shared} />
        </details>
      </div>
    </section>
  );
}
