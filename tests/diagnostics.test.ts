import { afterEach, describe, expect, it, vi } from "vitest";
import { parseClaudeOutput } from "../src/core/claude";
import {
  APP_SECTION,
  SERVICE_SECTION,
  CLAUDE_TIMEOUT_MS,
  readOnlyIo,
  runDiagnostics,
  testWriter,
  type Check,
  type Section,
} from "../src/core/diagnostics";
import { diagnosticsReport, redact } from "../src/core/diagnosticsReport";
import { AppError, type AppErrorInfo } from "../src/core/errors";
import { SWITCH_ON } from "../src/core/gameSettings";
import { readCache, writeCache } from "../src/core/games/cacheFile";
import type { Io } from "../src/core/io";
import { LANGUAGES, type Localized } from "../src/core/language";
import type { GameModule } from "../src/core/types";
import { warn, withWarnings, type Warning } from "../src/core/warnings";
import { filesIo } from "./skyrimFixtures";

const localized = (text: string) => Object.fromEntries(LANGUAGES.map((l) => [l, text])) as Localized;
const field = (key: string) => ({ key, label: localized(key), help: localized(""), defaultValue: "" });

const CLAUDE = { service: "claude", model: "sonnet" } as const;
const SAVES = "S:\\saves";
const CHARACTER = { id: "0A1B2C3D", name: "Brynja", lastPlayedMs: 1, saveCount: 2 };

function testGame(overrides: Partial<GameModule> = {}): GameModule {
  return {
    id: "test",
    name: "Test",
    tagline: localized(""),
    settingFields: [field("saveDir"), field("gameDir"), field("backupRoot")],
    resolveFolders: async () => ({ saveDir: SAVES, gameDir: null, backupRoot: "B:" }),
    detect: async () => true,
    listCharacters: async () => [CHARACTER],
    backup: async () => ({ copied: 0, skipped: 0, backupDir: "" }),
    backupFolders: async () => [],
    loadCharacter: async () => ({ character: CHARACTER, saves: [], historyBySave: new Map() }),
    ...overrides,
  };
}

function testIo(files: Record<string, string> = {}): Io {
  return { ...filesIo({ [`${SAVES}\\a.sav`]: "x", ...files }), claudeVersion: async () => "2.1.0", runClaude: async () => ({ ok: true }) };
}

async function sectionsOf(io: Io, game: GameModule, enabled: string[]): Promise<Section[]> {
  const sections: Section[] = [];
  await runDiagnostics(io, {
    writer: CLAUDE,
    games: [game],
    enabled,
    language: "en",
    onStart: () => {},
    onSection: (s) => sections.push(s),
  });
  return sections;
}

async function diagnose(io: Io, game: GameModule, enabled = [game.id]): Promise<Record<string, Check[]>> {
  return Object.fromEntries((await sectionsOf(io, game, enabled)).map((s) => [s.id, s.checks]));
}

const summary = (checks: Check[]) => checks.map((c) => `${c.status} ${c.info.code}`);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Claude check", () => {
  const failing = (info: AppErrorInfo) => ({
    ...testIo(),
    runClaude: async () => {
      throw new AppError(info);
    },
  });

  it("reports an answer", async () => {
    expect(await testWriter(testIo(), CLAUDE)).toMatchObject({
      status: "ok",
      info: { code: "claudeAnswers", model: "sonnet" },
    });
  });

  it("sends nothing but the test message", async () => {
    const runClaude = vi.fn(async () => ({ ok: true }));
    await testWriter({ ...testIo(), runClaude }, { ...CLAUDE, model: "opus" });
    expect(runClaude.mock.calls[0]).toMatchObject([{ model: "opus", prompt: "Set ok to true." }, {}]);
  });

  it("names the cause of a refusal", async () => {
    const check = await testWriter(failing({ code: "claudeError", detail: "no", cause: "signedOut" }), CLAUDE);
    expect(check).toMatchObject({ status: "problem", info: { code: "claudeFailed", cause: "signedOut" } });
  });

  it("tells that Claude Code does not start", async () => {
    const check = await testWriter(failing({ code: "claudeLaunch", detail: "not found" }), CLAUDE);
    expect(check.info.code).toBe("claudeMissing");
  });

  it("gives up after the time limit and stops the process", async () => {
    vi.useFakeTimers();
    let stopped = false;
    const runClaude: Io["runClaude"] = (_request, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          stopped = true;
          reject(signal.reason);
        });
      });
    const pending = testWriter({ ...testIo(), runClaude }, CLAUDE);
    await vi.advanceTimersByTimeAsync(CLAUDE_TIMEOUT_MS);
    expect(await pending).toMatchObject({ status: "problem", info: { code: "claudeNoAnswer", seconds: 30 } });
    expect(stopped).toBe(true);
  });

  it("makes no call when Claude Code is missing", async () => {
    const runClaude = vi.fn();
    const io: Io = {
      ...testIo(),
      runClaude,
      claudeVersion: async () => {
        throw new AppError({ code: "claudeLaunch", detail: "not found" });
      },
    };
    const sections = await diagnose(io, testGame());
    expect(summary(sections[SERVICE_SECTION])).toEqual(["problem claudeMissing"]);
    expect(runClaude).not.toHaveBeenCalled();
  });
});

describe("cause of a Claude error", () => {
  const causeOf = (output: object) => {
    try {
      parseClaudeOutput(JSON.stringify({ is_error: true, result: "x", ...output }), "", 1);
    } catch (error) {
      const info = (error as AppError).info;
      return info.code === "claudeError" ? info.cause : info.code;
    }
  };

  it("is read from Claude Code's output", () => {
    expect(causeOf({ api_error: "no_credential", api_error_status: null })).toBe("signedOut");
    expect(causeOf({ api_error: "connection_failed" })).toBe("offline");
    expect(causeOf({ api_error_status: 404 })).toBe("unknownModel");
    expect(causeOf({ api_error_status: 429 })).toBe("limit");
    expect(causeOf({})).toBeUndefined();
  });
});

describe("app files", () => {
  it("counts the parties whose data can be read", async () => {
    const io = testIo({ "A:\\test\\0A1B2C3D\\notes.json": "{}" });
    const sections = await diagnose(io, testGame());
    expect(sections[APP_SECTION]).toEqual([{ status: "ok", info: { code: "appFiles", count: 1 } }]);
  });

  it("lists every damaged file, of disabled games too", async () => {
    const io = testIo({
      "A:\\config.json": "{",
      "A:\\test\\0A1B2C3D\\notes.json": "nope",
      "A:\\test\\0A1B2C3D\\todos.json": JSON.stringify({ items: 3 }),
    });
    const sections = await diagnose(io, testGame(), []);
    expect(sections[APP_SECTION].map((c) => c.info)).toMatchObject([
      { code: "appFileUnreadable", path: "A:\\config.json" },
      { code: "appFileUnreadable", path: "A:\\test\\0A1B2C3D\\notes.json" },
      { code: "appFileUnreadable", path: "A:\\test\\0A1B2C3D\\todos.json" },
    ]);
    expect(sections.test).toBeUndefined();
  });
});

describe("game checks", () => {
  it("reports folders, copies and the latest partie", async () => {
    const { test } = await diagnose(testIo(), testGame());
    expect(summary(test)).toEqual([
      "ok folderFound",
      "warning folderMissing",
      "warning backupNone",
      "ok partieRead",
    ]);
  });

  it("takes no switch for a folder", async () => {
    const settingFields = [field("saveDir"), { ...field("sendNotes"), kind: "switch" as const, defaultValue: SWITCH_ON }];
    const { test } = await diagnose(testIo(), testGame({ settingFields }));
    expect(summary(test)).toEqual(["ok folderFound", "warning backupNone", "ok partieRead"]);
  });

  it("gives the date of the newest copied file, in subfolders too", async () => {
    const io = testIo({ "B:\\Brynja\\old.sav": "x", "B:\\Brynja\\saves\\new.sav": "x" });
    const listDir = io.listDir;
    io.listDir = async (dir) =>
      (await listDir(dir)).map((e) => ({ ...e, mtimeMs: e.isDir ? 999 : e.name === "new.sav" ? 20 : 10 }));
    const { test } = await diagnose(io, testGame({ backupFolders: async () => ["B:\\Brynja"] }));
    expect(test).toContainEqual({ status: "ok", info: { code: "backupLatest", dateMs: 20 } });
  });

  it("reads the partie played last", async () => {
    const loadCharacter = vi.fn(testGame().loadCharacter);
    const recent = { ...CHARACTER, id: "recent", lastPlayedMs: 5 };
    await diagnose(testIo(), testGame({ listCharacters: async () => [CHARACTER, recent, CHARACTER], loadCharacter }));
    expect(loadCharacter.mock.calls.map((c) => c[1])).toEqual(["recent"]);
  });

  it("reads the saves, not what was kept of them", async () => {
    const io = testIo();
    await writeCache(io, "test-saves", "1", "kept");
    const known = (access: Io) => readCache(access, "test-saves", "1", (content) => content);
    let found: unknown = "not asked";
    await diagnose(io, testGame({ loadCharacter: async (access) => ((found = await known(access)), testGame().loadCharacter(access, "")) }));
    expect([await known(io), found]).toEqual(["kept", null]);
  });

  it("brings out the failures the app does without", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const game = testGame({
      loadCharacter: async () => {
        warn("names", "Unreadable plugin", new Error("bad"), "a.esp");
        warn("saves", "Save not read", new Error("bad"), "one");
        warn("saves", "Save not read", new Error("bad"), "two");
        return { character: CHARACTER, saves: [], historyBySave: new Map() };
      },
    });
    const { test } = await diagnose(testIo(), game);
    const areas = test.flatMap(({ info }) =>
      info.code === "partlyRead" ? [`${info.area} ${info.warnings.length}`] : [],
    );
    expect(areas).toEqual(["names 1", "saves 2"]);
  });

  it("tells an unreadable partie from a game without saves", async () => {
    const broken = testGame({
      loadCharacter: async () => {
        throw new Error("bad save");
      },
    });
    expect(summary((await diagnose(testIo(), broken)).test)).toContain("problem partieUnreadable");
    const empty = testGame({ listCharacters: async () => [] });
    expect(summary((await diagnose(testIo(), empty)).test)).toContain("warning noPartie");
  });

  it("goes on when one check fails", async () => {
    const game = testGame({
      resolveFolders: async () => {
        throw new Error("no registry");
      },
    });
    expect(summary((await diagnose(testIo(), game)).test)).toEqual([
      "problem checkFailed",
      "warning backupNone",
      "ok partieRead",
    ]);
  });

  it("writes nothing", async () => {
    const io = testIo();
    const writeText = vi.fn(async () => {});
    const copyFile = vi.fn(async () => true);
    const game = testGame({
      loadCharacter: async (given) => {
        await given.writeText("A:\\cache\\x.json", "{}");
        await given.copyFile("a", "b", { size: 0, mtimeMs: 0 });
        return { character: CHARACTER, saves: [], historyBySave: new Map() };
      },
    });
    expect(summary((await diagnose({ ...io, writeText, copyFile }, game)).test)).toContain("ok partieRead");
    expect(writeText).not.toHaveBeenCalled();
    expect(copyFile).not.toHaveBeenCalled();
    expect(readOnlyIo({ ...io, moveToTrash: async () => {} }).moveToTrash).toBeUndefined();
  });

  it("stops when asked", async () => {
    const abort = new AbortController();
    const seen: string[] = [];
    const run = runDiagnostics(testIo(), {
      writer: CLAUDE,
      games: [testGame()],
      enabled: ["test"],
      language: "en",
      signal: abort.signal,
      onStart: (id) => {
        seen.push(id);
        abort.abort();
      },
      onSection: () => {},
    });
    await expect(run).rejects.toThrow();
    expect(seen).toEqual([SERVICE_SECTION]);
  });
});

describe("warnings", () => {
  it("are collected only while something listens", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const seen: Warning[] = [];
    await withWarnings((w) => seen.push(w), async () => warn("cache", "inside", null));
    warn("cache", "outside", null);
    expect(seen.map((w) => w.message)).toEqual(["inside"]);
  });
});

describe("report", () => {
  const HOME = "C:\\Users\\me";
  const context = {
    appVersion: "0.1.0",
    date: new Date("2026-12-11T10:00:00Z"),
    uiLanguage: "fr",
    writingLanguage: "fr",
    writer: CLAUDE,
    homeDir: HOME,
  };

  it("hides the home folder, addresses, saves and parties", () => {
    const text = redact(
      "c:/users/ME/x C:\\\\Users\\\\me\\\\y me@example.com Save12_0A1B2C3D_0_42.ess Exitsave3_0A1B2C3D_42.sfs Brynja_0A BrynjaX Brynja (fr)",
      HOME,
      ["Brynja", "Brynja (fr)"],
    );
    expect(text).toBe("%USERPROFILE%/x %USERPROFILE%\\y <email> <save> <save> <partie>_0A BrynjaX <partie>");
  });

  it.each([
    ["a Steam id", "D:\\Saves\\EldenRing\\76561190000000000\\ER0000.sl2 (locked)", "D:\\Saves\\EldenRing\\<account>\\ER0000.sl2 (locked)"],
    ["a Steam id anywhere else", "76561190000000000-old, id:76561200000000000.", "<account>-old, id:<account>."],
    ["Steam's folder of an account", "C:\\Steam\\userdata\\1234\\1086940\\remote", "C:\\Steam\\userdata\\<account>\\1086940\\remote"],
    ["Steam's achievements", "C:/Steam/appcache/stats/UserGameStats_1234_1245620.bin", "C:/Steam/appcache/stats/UserGameStats_<account>_1245620.bin"],
    ["a folder with a long number", "saveDir: D:\\SaveGames\\12345678", "saveDir: D:\\SaveGames\\<account>"],
    ["a folder inside the one of a Steam id", "D:\\Saves\\76561190000000000\\12345678\\1.sav", "D:\\Saves\\<account>\\<account>\\1.sav"],
    ["a folder of Epic Games", "D:/SaveGames/0a1b2c3d0a1b2c3d0a1b2c3d0a1b2c3d/Run.sav", "D:/SaveGames/<account>/Run.sav"],
    ["a copy of a folder of Epic Games", "D:/SaveGames/0a1b2c3d0a1b2c3d0a1b2c3d0a1b2c3d_2/Run.sav", "D:/SaveGames/<account>_2/Run.sav"],
    ["an address that begins with a number", "D:\\12345678@example.com\\1.sav", "<email>"],
  ])("hides an account: %s", (_what, text, hidden) => {
    expect(redact(text, HOME, [])).toBe(hidden);
    // Quoted as JSON.
    expect(redact(JSON.stringify(text), HOME, [])).toBe(`"${hidden}"`);
  });

  it("keeps the numbers that name no account", () => {
    const text = "D:\\Backups\\1700000000-ER0000.sl2 D:\\x\\1700000000.json D:\\Crimson\\0012\\1.paz 1700000000 ms";
    expect(redact(text, HOME, [])).toBe(text);
  });

  it("hides the folder of a partie, which may hold the character's name", async () => {
    // As Mass Effect names it.
    const id = "ME1-Brynja00";
    const game = testGame({
      listCharacters: async () => [{ ...CHARACTER, id, name: "Brynja Shepard" }],
      loadCharacter: async () => {
        throw new AppError({ code: "noSaves", characterId: id });
      },
    });
    const io = testIo({ [`A:\\test\\${id}\\notes.json`]: "nope" });
    for (const enabled of [[], [game.id]]) {
      const report = diagnosticsReport(await sectionsOf(io, game, enabled), context);
      expect(report).toContain("- [problem] appFileUnreadable: A:\\test\\<partie>\\notes.json (invalid JSON)");
      expect(report).not.toContain("Brynja");
      if (enabled.length > 0) expect(report).toContain('partieUnreadable: noSaves {"code":"noSaves","characterId":"<partie>"}');
    }
    // A chronicle of its own may not exist yet.
    expect(diagnosticsReport(await sectionsOf(testIo(), game, [game.id]), context)).not.toContain("Brynja");
  });

  it("never quotes a damaged file", () => {
    let detail = "";
    try {
      JSON.parse("Kept the axe");
    } catch (error) {
      detail = (error as Error).message;
    }
    expect(detail).toContain("Kept the axe");
    const info = { code: "appFileUnreadable", path: "notes.json", detail } as const;
    const report = diagnosticsReport([{ id: "app", names: [], checks: [{ status: "problem", info }] }], context);
    expect(report).toContain("- [problem] appFileUnreadable: notes.json (invalid JSON)");
  });

  it("groups the same failures and leaves their subject out", () => {
    const warnings: Warning[] = ["a.ess", "b.ess"].map((subject) => ({
      area: "saves",
      message: "Save not read",
      subject,
      error: new Error("bad header"),
    }));
    const section: Section = {
      id: "test",
      names: ["Brynja"],
      checks: [
        { status: "ok", info: { code: "partieRead", name: "Brynja", saves: 2, episodes: 1 } },
        { status: "warning", info: { code: "partlyRead", area: "saves", warnings } },
        { status: "warning", info: { code: "folderMissing", key: "saveDir", label: localized(""), path: `${HOME}\\S` } },
      ],
    };
    expect(diagnosticsReport([section], context)).toBe(
      [
        "Game Chronicle 0.1.0 diagnostics, 2026-12-11T10:00:00.000Z",
        "Interface: fr, recaps: fr, service: claude, model: sonnet",
        "",
        "## test",
        "",
        "- [ok] partieRead: 2 saves, 1 episodes",
        "- [warning] partlyRead: saves",
        "  - Save not read (bad header) x2",
        "- [warning] folderMissing: saveDir: %USERPROFILE%\\S",
        "",
      ].join("\n"),
    );
  });
});
