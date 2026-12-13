import { describe, expect, it } from "vitest";
import { filterGroups, queryWords } from "../src/core/search";
import type { Language } from "../src/core/language";
import { MESSAGES } from "../src/ui/i18n";
import { SETTINGS_PARTS as P, settingsSections, type SettingsContext } from "../src/ui/settingsSections";

const context = (language: Language, change: Partial<SettingsContext> = {}): SettingsContext => ({
  language,
  appVersion: "1.0.0",
  hasLinks: true,
  hasLicenses: false,
  hasKeyField: true,
  listedModels: [],
  ...change,
});

const shown = (query: string, language: "fr" | "en" | "zh-CN" = "fr") =>
  [...filterGroups(settingsSections(MESSAGES[language], context(language)), queryWords(query), "wordStart").shown];

describe("settings search", () => {
  it("finds a setting by the name of one of its choices", () => {
    expect(shown("sombre")).toEqual([P.appearance, P.theme]);
  });

  it("finds a setting by its help", () => {
    expect(shown("horloge")).toEqual([P.window, P.closeToTray]);
  });

  it("finds the writing service by a field another service shows", () => {
    expect(shown("clé d'accès")).toEqual([P.service]);
  });

  it("finds words by their start, not inside another word", () => {
    expect(shown("notif")).toEqual(expect.arrayContaining([P.window, P.notifications]));
    expect(shown("clé")).toEqual([P.service]);
  });

  it("finds words inside a text written without spaces", () => {
    // "题" ends "主题" (theme), and "通知" follows "Windows " in the notifications' title.
    expect(shown("题", "zh-CN")).toContain(P.theme);
    expect(shown("通知", "zh-CN")).toContain(P.notifications);
  });

  it("searches what the screen shows", () => {
    expect(shown("150")).toEqual([P.appearance, P.textSize]);
    const search = (query: string, change: Partial<SettingsContext>) =>
      filterGroups(settingsSections(MESSAGES.fr, context("fr", change)), queryWords(query), "wordStart").count;
    expect(search("github", { hasLinks: false })).toBe(0);
    expect(shown("github")).toEqual([P.about]);
    expect(search("composants", {})).toBe(0);
    expect(search("composants", { hasLicenses: true })).toBe(1);
    expect(search("chercher", {})).toBe(1);
    expect(search("llama", {})).toBe(0);
    expect(search("llama", { listedModels: ["llama-3.1-8b"] })).toBe(1);
  });

  it("searches in the interface language", () => {
    expect(shown("dark")).toEqual([]);
    expect(shown("dark", "en")).toEqual([P.appearance, P.theme]);
  });

  it("gives every part its own id", () => {
    const ids = settingsSections(MESSAGES.fr, context("fr")).flatMap((s) => [s.id, ...s.items.map((i) => i.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(Object.values(P).sort());
  });
});
