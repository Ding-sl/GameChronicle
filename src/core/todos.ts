/**
 * The player's own to-do list for a character ("come back for the item at the bottom of
 * the cave"). Written only by the user: updates never read or change it, and it is never
 * sent to Claude.
 */
import { AppError } from "./errors";

export interface Todo {
  id: string;
  text: string;
  /** Episode the task belongs to. Kept even when that episode no longer exists. */
  episodeId?: string;
  createdAt: string;
  /** Set when the task is ticked off. */
  doneAt?: string;
}

export function createTodo(text: string, episodeId: string | undefined, now = new Date()): Todo {
  const trimmed = text.trim();
  if (trimmed === "") throw new AppError({ code: "emptyTodo" });
  return {
    id: crypto.randomUUID(),
    text: trimmed,
    ...(episodeId ? { episodeId } : {}),
    createdAt: now.toISOString(),
  };
}

export function setTodoDone(todos: Todo[], id: string, isDone: boolean, now = new Date()): Todo[] {
  return todos.map((t) => {
    if (t.id !== id) return t;
    const { doneAt: _previous, ...open } = t;
    return isDone ? { ...open, doneAt: now.toISOString() } : open;
  });
}

/** Replaces the text and the episode link; an empty `episodeId` unlinks the task. */
export function updateTodo(todos: Todo[], id: string, text: string, episodeId: string | undefined): Todo[] {
  const trimmed = text.trim();
  if (trimmed === "") throw new AppError({ code: "emptyTodo" });
  return todos.map((t) => {
    if (t.id !== id) return t;
    const { episodeId: _previous, ...rest } = t;
    return { ...rest, text: trimmed, ...(episodeId ? { episodeId } : {}) };
  });
}

export const removeTodo = (todos: Todo[], id: string): Todo[] => todos.filter((t) => t.id !== id);

/** Open tasks in the order they were added, done tasks most recently ticked first. */
export function splitTodos(todos: Todo[]): { open: Todo[]; done: Todo[] } {
  const open = todos.filter((t) => !t.doneAt);
  const done = todos
    .filter((t) => t.doneAt)
    .sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  return { open, done };
}

const isTodo = (value: unknown): value is Todo => {
  if (typeof value !== "object" || value === null) return false;
  const t = value as Record<string, unknown>;
  return (
    typeof t.id === "string" &&
    typeof t.text === "string" &&
    typeof t.createdAt === "string" &&
    (t.episodeId === undefined || typeof t.episodeId === "string") &&
    (t.doneAt === undefined || typeof t.doneAt === "string")
  );
};

/** Validates the content of todos.json; throws rather than dropping a task silently. */
export function parseTodos(value: unknown): Todo[] {
  const items = (value as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) throw new Error("task list missing");
  const invalid = items.findIndex((t) => !isTodo(t));
  if (invalid >= 0) throw new Error(`task ${invalid + 1} is malformed`);
  return items;
}
