import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Io } from "../src/core/io";
import type { GameModule } from "../src/core/types";
import { GameSettingsScreen } from "../src/ui/GameSettingsScreen";
import { MESSAGES } from "../src/ui/i18n";
import { I18nProvider } from "../src/ui/i18n/context";

const t = MESSAGES.en;
const game = { id: "test", name: "Test", settingFields: [] } as unknown as GameModule;

/** Save and Cancel: whether each can be used, and the reason it gives. */
function actionsOf({ isUpdating = false, isHeld = false }) {
  const nothing = () => {};
  const screen = createElement(GameSettingsScreen, {
    io: {} as Io,
    game,
    createGame: () => game,
    writingLanguage: "en",
    values: {},
    isAutoUpdate: false,
    onSave: async () => {},
    isUpdating,
    isHeld,
    onImporting: nothing,
    onCleaning: nothing,
    onClose: nothing,
  });
  const html = renderToStaticMarkup(createElement(I18nProvider, { language: "en", children: screen }));
  const reason = /<p id="settings-locked"[^>]*>([^<]*)</.exec(html)?.[1];
  return [t.common.save, t.common.cancel].map((label) => {
    const button = new RegExp(`<button([^>]*)>${label}</button>`).exec(html)![1];
    return { isLocked: button.includes('aria-disabled="true"'), reason: button.includes("settings-locked") ? reason : undefined };
  });
}

describe("settings of a game", () => {
  it("can be saved and left", () => {
    expect(actionsOf({})).toEqual([{ isLocked: false }, { isLocked: false }]);
  });

  it("cannot be saved while an update runs, which would go on with the former ones, but can be left", () => {
    expect(actionsOf({ isUpdating: true })).toEqual([{ isLocked: true, reason: t.diagnostics.busy }, { isLocked: false }]);
  });

  it("can be neither saved nor left during an import or a clean-up", () => {
    const held = { isLocked: true, reason: t.gameSettings.held };
    expect(actionsOf({ isHeld: true })).toEqual([held, held]);
    expect(actionsOf({ isHeld: true, isUpdating: true })).toEqual([held, held]);
  });
});
