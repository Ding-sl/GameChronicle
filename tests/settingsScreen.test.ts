import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_ICON_SIZE,
  DEFAULT_PALETTE,
  DEFAULT_TEXT_SIZE,
  DEFAULT_THEME,
  DEFAULT_TILE_STYLE,
} from "../src/core/appearance";
import type { Io } from "../src/core/io";
import type { ServiceId } from "../src/core/services";
import { MESSAGES } from "../src/ui/i18n";
import { I18nProvider } from "../src/ui/i18n/context";
import { SettingsScreen } from "../src/ui/SettingsScreen";

const t = MESSAGES.en;

/** The reason Save gives for waiting, or null when it can be used. Cancel always can. */
function saveHeldBy({ isBusy, service }: { isBusy: boolean; service?: ServiceId }): string | null {
  const screen = createElement(SettingsScreen, {
    io: {} as Io,
    config: { lastCharacter: {}, model: "sonnet", gameSettings: {} },
    uiLanguage: "en",
    writingLanguage: "en",
    theme: DEFAULT_THEME,
    palette: DEFAULT_PALETTE,
    textSize: DEFAULT_TEXT_SIZE,
    tileStyle: DEFAULT_TILE_STYLE,
    iconSize: DEFAULT_ICON_SIZE,
    initialService: service,
    isForModel: false,
    isBusy,
    onSave: async () => {},
    onOpenDiagnostics: () => {},
    onClose: () => {},
  });
  const html = renderToStaticMarkup(createElement(I18nProvider, { language: "en", children: screen }));
  // The last of each: a dialog of the screen has a Cancel of its own.
  const attributesOf = (label: string) => [...html.matchAll(new RegExp(`<button([^>]*)>${label}</button>`, "g"))].at(-1)![1];
  expect(attributesOf(t.common.cancel)).toContain('aria-disabled="false"');
  const save = attributesOf(t.common.save);
  if (save.includes('aria-disabled="false"')) return null;
  expect(save).toContain('aria-describedby="settings-locked"');
  return /<p id="settings-locked"[^>]*>([^<]*)</.exec(html)![1];
}

describe("settings of the app", () => {
  it("cannot be saved with another writing service while an update writes with the current one", () => {
    expect(saveHeldBy({ isBusy: true, service: "lmstudio" })).toBe(t.service.waitToChange);
    expect(saveHeldBy({ isBusy: false, service: "lmstudio" })).toBeNull();
  });

  it("can be saved during an update when the writing service stays the same", () => {
    expect(saveHeldBy({ isBusy: true })).toBeNull();
    expect(saveHeldBy({ isBusy: true, service: "claude" })).toBeNull();
  });
});
