import { describe, expect, it } from "vitest";
import { AppError, type AppErrorInfo } from "../src/core/errors";
import { LANGUAGES, matchLanguage, resolveLanguages } from "../src/core/language";
import { systemPrompt } from "../src/core/prompts";
import { errorText, formatElapsed, MESSAGES } from "../src/ui/i18n";

describe("matchLanguage", () => {
  it("takes the first supported language, by exact tag or by base language", () => {
    expect(matchLanguage(["fr-FR", "en-US"])).toBe("fr");
    expect(matchLanguage(["de-DE", "pt-PT"])).toBe("pt-BR");
    expect(matchLanguage(["zh-TW"])).toBe("zh-CN");
    expect(matchLanguage(["es-MX"])).toBe("es");
    expect(matchLanguage(["pt-BR"])).toBe("pt-BR");
  });

  it("falls back to English", () => {
    expect(matchLanguage(["de-DE", "ja"])).toBe("en");
    expect(matchLanguage([])).toBe("en");
  });
});

describe("resolveLanguages", () => {
  it("follows the system, then the interface, when the config says nothing", () => {
    expect(resolveLanguages({}, ["ru-RU"])).toEqual({ uiLanguage: "ru", writingLanguage: "ru" });
    expect(resolveLanguages({ uiLanguage: "es" }, ["ru-RU"])).toEqual({ uiLanguage: "es", writingLanguage: "es" });
  });

  it("keeps the two languages independent", () => {
    expect(resolveLanguages({ uiLanguage: "en", writingLanguage: "fr" }, ["ru"])).toEqual({
      uiLanguage: "en",
      writingLanguage: "fr",
    });
  });

  it("ignores a value the app does not know", () => {
    expect(resolveLanguages({ uiLanguage: "xx" as never }, ["fr"]).uiLanguage).toBe("fr");
  });
});

describe("systemPrompt", () => {
  it("names the writing language and its form of address", () => {
    expect(systemPrompt("fr")).toContain("You write in French");
    expect(systemPrompt("fr")).toContain('"tu"');
    expect(systemPrompt("ru")).toContain('"ты"');
    expect(systemPrompt("zh-CN")).toContain("Simplified Chinese");
  });
});

/** Calls every entry of a dictionary with sample arguments and collects the texts. */
function allTexts(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  if (typeof node === "function") {
    const call = node as (...args: unknown[]) => string;
    let sample: string;
    try {
      sample = call(3, 7, "x");
    } catch {
      sample = call(["a", "b"]); // the one entry that takes a list (places)
    }
    return [[path, sample]];
  }
  return Object.entries(node as Record<string, unknown>)
    .filter(([key]) => key !== "error")
    .flatMap(([key, value]) => allTexts(value, path ? `${path}.${key}` : key));
}

const ERRORS: AppErrorInfo[] = [
  { code: "unreadableFile", path: "p", detail: "d" },
  { code: "noSaves", characterId: "0A1B2C3D" },
  { code: "emptyTodo" },
  { code: "claudeLaunch", detail: "d" },
  { code: "claudeOutput", exitCode: 1, detail: "d" },
  { code: "claudeError", detail: "d" },
  { code: "updateCancelled" },
];

describe("interface dictionaries", () => {
  for (const language of LANGUAGES) {
    it(`${language}: every text is filled in`, () => {
      for (const [path, text] of allTexts(MESSAGES[language])) {
        expect(text.trim(), path).not.toBe("");
        expect(text, path).not.toContain("undefined");
      }
      for (const info of ERRORS) {
        expect(errorText(MESSAGES[language], new AppError(info)).trim(), info.code).not.toBe("");
      }
    });
  }

  it("uses the plural forms of each language", () => {
    expect(MESSAGES.fr.chronicle.progressUpToDate(1)).toBe("Chronique à jour · 1 fichier sauvegardé");
    expect(MESSAGES.fr.chronicle.progressUpToDate(0)).toBe("Chronique à jour · 0 fichier sauvegardé");
    expect(MESSAGES.en.chronicle.progressUpToDate(2)).toBe("Chronicle up to date · 2 files backed up");
    expect(MESSAGES.ru.chronicle.progressUpToDate(1)).toBe("Хроника актуальна · скопирован 1 файл");
    expect(MESSAGES.ru.chronicle.progressUpToDate(3)).toBe("Хроника актуальна · скопировано 3 файла");
    expect(MESSAGES.ru.chronicle.progressUpToDate(11)).toBe("Хроника актуальна · скопировано 11 файлов");
  });

  it("says how long an update took, to the second", () => {
    expect(formatElapsed(65_000, MESSAGES.fr)).toBe("1 min 05 s");
    expect(formatElapsed(24_600, MESSAGES.fr)).toBe("25 s");
    expect(formatElapsed(200, MESSAGES.en)).toBe("1 s");
    expect(MESSAGES.fr.chronicle.progressDone(3, 0, "1 min 05 s")).toBe(
      "3 épisodes rédigés en 1 min 05 s · 0 fichier sauvegardé",
    );
  });

  it("shows other errors as they are", () => {
    expect(errorText(MESSAGES.en, new Error("disk full"))).toBe("disk full");
  });
});
