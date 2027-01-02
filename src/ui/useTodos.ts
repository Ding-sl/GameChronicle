import { useCallback, useMemo, useRef, useState } from "react";
import type { Io } from "../core/io";
import type { Language } from "../core/language";
import { saveTodos } from "../core/store";
import { createTodo, removeTodo, setTodoDone, updateTodo, type Todo } from "../core/todos";
import { useI18n } from "./i18n/context";

/** An episode as offered in task forms and links. */
export interface EpisodeChoice {
  id: string;
  number: number;
  title: string;
  /** That of a written title; absent for "to be written", in the interface's. */
  language?: Language;
}

export interface TodoControls {
  todos: Todo[];
  /** Replaces the list without saving (initial load). */
  load: (todos: Todo[]) => void;
  add: (text: string, episodeId: string | undefined) => void;
  setDone: (todo: Todo, isDone: boolean) => void;
  edit: (todo: Todo, text: string, episodeId: string | undefined) => void;
  remove: (todo: Todo) => void;
}

/**
 * Holds the character's to-do list and saves every change. Saves are chained so a quick
 * series of changes always ends with the latest list on disk.
 */
export function useTodos(
  io: Io,
  gameId: string,
  characterId: string,
  announce: (message: string) => void,
  onError: (error: unknown) => void,
): TodoControls {
  const { t } = useI18n();
  const [todos, setTodos] = useState<Todo[]>([]);
  const current = useRef<Todo[]>([]);
  const saving = useRef<Promise<void>>(Promise.resolve());

  const commit = useCallback(
    (next: Todo[], message: string) => {
      current.current = next;
      setTodos(next);
      announce(message);
      saving.current = saving.current
        .then(() => saveTodos(io, gameId, characterId, next))
        .catch(onError);
    },
    [io, gameId, characterId, announce, onError],
  );

  const load = useCallback((list: Todo[]) => {
    current.current = list;
    setTodos(list);
  }, []);

  return useMemo(
    () => ({
      todos,
      load,
      add: (text, episodeId) => {
        const todo = createTodo(text, episodeId);
        commit([...current.current, todo], t.todos.announceAdded(todo.text));
      },
      setDone: (todo, isDone) =>
        commit(
          setTodoDone(current.current, todo.id, isDone),
          isDone ? t.todos.announceDone(todo.text) : t.todos.announceReopened(todo.text),
        ),
      edit: (todo, text, episodeId) =>
        commit(updateTodo(current.current, todo.id, text, episodeId), t.todos.announceEdited(text.trim())),
      remove: (todo) => commit(removeTodo(current.current, todo.id), t.todos.announceRemoved(todo.text)),
    }),
    [todos, load, commit, t],
  );
}
