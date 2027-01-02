import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EpisodeView } from "../src/core/chronicle";
import type { Io } from "../src/core/io";
import type { GameDataSummary } from "../src/core/removal";
import type { GameModule } from "../src/core/types";
import { AddGameDialog } from "../src/ui/AddGameDialog";
import { BackgroundBar } from "../src/ui/BackgroundBar";
import { BottomNav } from "../src/ui/BottomNav";
import { DeleteGameDialog } from "../src/ui/DeleteGameDialog";
import { EpisodeCard } from "../src/ui/EpisodeCard";
import { EpisodeVersions } from "../src/ui/EpisodeVersions";
import { GameView } from "../src/ui/GameView";
import type { Entry } from "../src/ui/hubEntries";
import { I18nProvider } from "../src/ui/i18n/context";
import type { TodoControls } from "../src/ui/useTodos";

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

const text = { title: "The pass", summary: "You cross it.", sourceHash: "h", generatedAt: "2026-12-01T20:00:00Z", model: "m" };
const episode = { id: "e", number: 1, saves: [], startRealMs: 0, endRealMs: 0, locations: [], entries: [], text } as unknown as EpisodeView;
const entry = { key: "test", name: "Test", tab: "enabled", art: {}, actions: [] } as unknown as Entry;

/** The parts of the page that wait for an update, which may start by itself. */
const waiting: [string, (isLocked: boolean) => ReactElement, string[], unknown[]?][] = [
  ["the menu", (isLocked) => createElement(BottomNav, { current: "games", isLocked, onGo: nothing }), ["Games", "Settings"]],
  [
    "the games beside a game's page",
    (isLocked) =>
      createElement(GameView, {
        io: {} as Io, tabLabel: "Enabled", entries: [entry], selected: entry, isLocked, hasChronicle: false, onSelect: nothing, onAllGames: nothing, children: null,
      }),
    ["All games", "Test"],
  ],
  [
    "an episode",
    (isLocked) =>
      createElement(EpisodeCard, {
        episode, note: "", isLocked, onNoteChange: async () => {}, todos: [], todoControls: {} as TodoControls, episodes: [], isOpen: true,
        onToggle: nothing, versions: [], onRestoreVersion: nothing, onCorrectionDraftChange: nothing, onCorrect: nothing,
      }),
    ["Edit episode", "Add a note to episode"],
  ],
  [
    "the earlier versions of an episode",
    (isLocked) => createElement(EpisodeVersions, { episodeNumber: 1, versions: [text], isLocked, onRestore: nothing }),
    ["Put back the version"],
    [true],
  ],
];

describe("buttons that wait for an update", () => {
  it.each(waiting)("say it without dropping the focus: %s", (_case, part, names, state = []) => {
    for (const isLocked of [true, false]) {
      started.with = [...state];
      const html = renderToStaticMarkup(createElement(I18nProvider, { language: "en", children: part(isLocked) }));
      const buttons = [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/gs)].map(([, attributes, content]) => ({
        name: /aria-label="([^"]*)"/.exec(attributes)?.[1] ?? content.replace(/<[^>]*>/g, ""),
        attributes,
      }));
      for (const name of names) {
        const button = buttons.find((b) => b.name.startsWith(name));
        expect(button?.attributes, `${name} among ${buttons.map((b) => b.name).join(", ")}`).toContain(`aria-disabled="${isLocked}"`);
      }
      for (const { attributes } of buttons) expect(attributes).not.toMatch(/\sdisabled/);
    }
  });
});

describe("buttons that work in place", () => {
  it.each<[string, ReactElement, string[], unknown[]?]>([
    // Delete waits for the summary of what would go.
    ["before a game is deleted", deletion, ["true", "false"]],
    ["a game being deleted or exported", deletion, ["true", "true", "true"], [summary, undefined, undefined, undefined, true]],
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
