import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Io } from "../src/core/io";
import type { GameDataSummary } from "../src/core/removal";
import type { GameModule } from "../src/core/types";
import { AddGameDialog } from "../src/ui/AddGameDialog";
import { BackgroundBar } from "../src/ui/BackgroundBar";
import { DeleteGameDialog } from "../src/ui/DeleteGameDialog";
import { I18nProvider } from "../src/ui/i18n/context";

/** The state the next component starts with, in the order of its `useState`; `undefined` leaves one as it is. */
const started = vi.hoisted(() => ({ with: [] as unknown[] }));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  const useState = (initial: unknown) => {
    const [value, set] = react.useState(initial);
    return [started.with.shift() ?? value, set];
  };
  return { ...react, useState };
});
afterEach(() => void (started.with = []));

const nothing = () => {};
const game = { id: "test", name: "Test" } as unknown as GameModule;
const bar = (isStopping: boolean) =>
  createElement(BackgroundBar, {
    status: { kind: "nothing", game: "Test" },
    isQuitting: false,
    held: null,
    isRunning: true,
    isStopping,
    onStop: nothing,
    onDismiss: nothing,
  });

const buttonsOf = (element: ReactElement) =>
  [...renderToStaticMarkup(createElement(I18nProvider, { language: "en", children: element })).matchAll(/<button([^>]*)>/g)].map(([, attributes]) => attributes);

const deletion = createElement(DeleteGameDialog, { io: {} as Io, game, onCancel: nothing, onConfirm: async () => {} });
const addition = createElement(AddGameDialog, { folder: "M:\\Games\\Test", onCancel: nothing, onConfirm: async () => {} });
const summary: GameDataSummary = { characters: 1, notes: 0, tasks: 0, backupFolders: [], backupBytes: 0 };

describe("buttons that work in place", () => {
  it.each<[string, ReactElement, string[], unknown[]?]>([
    // Delete waits for the summary of what would go.
    ["before a game is deleted", deletion, ["true", "false"]],
    ["a game being exported", deletion, ["true", "true", "true"], [summary, undefined, undefined, undefined, "export"]],
    ["a game being deleted", deletion, ["true", "true", "true"], [summary, undefined, undefined, undefined, "deletion"]],
    ["before a game is added", addition, ["false", "false"]],
    ["a game being added", addition, ["true", "true"], [undefined, undefined, true]],
    ["stopping an update", bar(false), ["false"]],
    ["an update being stopped", bar(true), ["true"]],
  ])("say that they wait without dropping the focus: %s", (_case, element, locked, state = []) => {
    started.with = [...state];
    const buttons = buttonsOf(element);
    expect(buttons.map((attributes) => /aria-disabled="(\w+)"/.exec(attributes)?.[1])).toEqual(locked);
    // `disabled` would drop the focus.
    for (const attributes of buttons) expect(attributes).not.toMatch(/\sdisabled/);
  });
});

describe("the dialog that deletes a game", () => {
  it.each([["export", false], ["deletion", true]])("only says so during the deletion: %s", (action, isSaid) => {
    started.with = [summary, undefined, undefined, undefined, action];
    const html = renderToStaticMarkup(createElement(I18nProvider, { language: "en", children: deletion }));
    expect(html.includes("Deleting…")).toBe(isSaid);
  });
});
