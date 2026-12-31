import { describe, expect, it } from "vitest";
import type { Io } from "../src/core/io";
import { loadTodos, saveTodos } from "../src/core/store";
import {
  createTodo,
  parseTodos,
  removeTodo,
  setTodoDone,
  splitTodos,
  updateTodo,
  type Todo,
} from "../src/core/todos";

const DAY = "2026-12-09T20:00:00.000Z";
const NEXT_DAY = "2026-12-10T20:00:00.000Z";

function memoryIo(): Io & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    homeDir: "H:",
    dataDir: "D:",
    listDir: async () => [],
    readBytes: async () => new Uint8Array(),
    readText: async (p) => files.get(p) ?? null,
    writeText: async (p, t) => void files.set(p, t),
    copyFile: async () => true,
    exists: async (p) => files.has(p),
    runClaude: async () => ({}),
  };
}

const cave = (): Todo => createTodo("  Rapporter la griffe d'or  ", "ep-7", new Date(DAY));

describe("todos", () => {
  it("creates a trimmed task linked to its episode", () => {
    const todo = cave();
    expect(todo).toMatchObject({ text: "Rapporter la griffe d'or", episodeId: "ep-7", createdAt: DAY });
    expect(todo.id).not.toBe(cave().id);
    expect(createTodo("Sans épisode", undefined)).not.toHaveProperty("episodeId");
  });

  it("refuses an empty task", () => {
    expect(() => createTodo("   ", undefined)).toThrow();
    expect(() => updateTodo([cave()], "x", " ", undefined)).toThrow();
  });

  it("ticks a task off and reopens it", () => {
    const todo = cave();
    const done = setTodoDone([todo], todo.id, true, new Date(NEXT_DAY));
    expect(done[0].doneAt).toBe(NEXT_DAY);
    expect(setTodoDone(done, todo.id, false)[0]).not.toHaveProperty("doneAt");
  });

  it("edits the text and moves or removes the episode link", () => {
    const todo = cave();
    const moved = updateTodo([todo], todo.id, "Vendre la griffe d'or", "ep-8");
    expect(moved[0]).toMatchObject({ id: todo.id, text: "Vendre la griffe d'or", episodeId: "ep-8", createdAt: DAY });
    expect(updateTodo(moved, todo.id, "Vendre la griffe d'or", undefined)[0]).not.toHaveProperty("episodeId");
  });

  it("removes only the given task", () => {
    const a = cave();
    const b = createTodo("Vendre les gemmes", undefined);
    expect(removeTodo([a, b], a.id)).toEqual([b]);
  });

  it("lists open tasks in order and done tasks most recent first", () => {
    const [a, b, c] = ["A", "B", "C"].map((t) => createTodo(t, undefined));
    let todos = setTodoDone([a, b, c], a.id, true, new Date(DAY));
    todos = setTodoDone(todos, c.id, true, new Date(NEXT_DAY));
    const { open, done } = splitTodos(todos);
    expect(open.map((t) => t.text)).toEqual(["B"]);
    expect(done.map((t) => t.text)).toEqual(["C", "A"]);
  });

  it("rejects a malformed file instead of dropping tasks", () => {
    expect(parseTodos({ items: [] })).toEqual([]);
    expect(() => parseTodos({ items: "nope" })).toThrow();
    expect(() => parseTodos({ items: [{ id: "1", text: 3, createdAt: DAY }] })).toThrow(/task 1/);
  });

  it("saves and loads the list per character", async () => {
    const io = memoryIo();
    expect(await loadTodos(io, "game", "C")).toEqual([]);
    const todos = [cave()];
    await saveTodos(io, "game", "C", todos);
    expect(await loadTodos(io, "game", "C")).toEqual(todos);
    expect(await loadTodos(io, "game", "other")).toEqual([]);
    io.files.set("D:\\game\\C\\todos.json", "{ broken");
    await expect(loadTodos(io, "game", "C")).rejects.toThrow(/unreadableFile/);
    // Read as an empty list, they would be lost at the next change.
    for (const malformed of ["{}", "null", JSON.stringify(todos)]) {
      io.files.set("D:\\game\\C\\todos.json", malformed);
      await expect(loadTodos(io, "game", "C")).rejects.toThrow(/unreadableFile/);
    }
  });
});
