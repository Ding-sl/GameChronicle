import { describe, expect, it } from "vitest";
import { backgroundParty, closedGames, lastPlayedGame, latestParty, partyById } from "../src/core/background";
import type { Io } from "../src/core/io";
import { LANGUAGES, type Localized } from "../src/core/language";
import { saveChronicle } from "../src/core/store";
import type { CharacterSummary, GameModule } from "../src/core/types";

function memoryIo(): Io {
  const files = new Map<string, string>();
  return {
    homeDir: "H:",
    dataDir: "D:",
    listDir: async () => [],
    readBytes: async () => new Uint8Array(),
    readText: async (p) => files.get(p) ?? null,
    writeText: async (p, t) => void files.set(p, t),
    copyFile: async () => {},
    exists: async (p) => files.has(p),
    runClaude: async () => ({}),
  };
}

const party = (id: string, lastPlayedMs: number): CharacterSummary => ({ id, name: id, lastPlayedMs, saveCount: 1 });

function game(id: string, characters: CharacterSummary[] | Error): GameModule {
  return {
    id,
    name: id,
    tagline: Object.fromEntries(LANGUAGES.map((l) => [l, ""])) as Localized,
    settingFields: [],
    resolveFolders: async () => ({}),
    detect: async () => true,
    listCharacters: async () => {
      if (characters instanceof Error) throw characters;
      return characters;
    },
    backup: async () => ({ copied: 0, skipped: 0, backupDir: "" }),
    backupFolders: async () => [],
    loadCharacter: async () => {
      throw new Error("not read here");
    },
  };
}

const episode = { title: "t", summary: "s", sourceHash: "h", generatedAt: "2026-01-01T00:00:00Z" };

describe("backgroundParty", () => {
  it("continues the party of the latest save once its chronicle has begun", async () => {
    const io = memoryIo();
    const g = game("g", [party("old", 1), party("new", 2)]);
    expect(await backgroundParty(io, g)).toBeNull();
    await saveChronicle(io, "g", "new", { episodes: { e1: episode } });
    expect((await backgroundParty(io, g))?.id).toBe("new");
  });

  it("never starts a chronicle: an older party's begun chronicle does not count", async () => {
    const io = memoryIo();
    await saveChronicle(io, "g", "old", { episodes: { e1: episode } });
    expect(await backgroundParty(io, game("g", [party("old", 1), party("new", 2)]))).toBeNull();
    expect(await backgroundParty(io, game("g", []))).toBeNull();
  });

  it("still names the latest party when its chronicle has not begun, for the copy of its saves", async () => {
    const io = memoryIo();
    await saveChronicle(io, "g", "old", { episodes: { e1: episode } });
    const latest = await latestParty(io, game("g", [party("old", 1), party("new", 2)]));
    expect(latest).toMatchObject({ party: { id: "new" }, isBegun: false });
    expect(await latestParty(io, game("g", []))).toBeNull();
  });

  it("finds a given party, the one whose texts were put off, whichever played last", async () => {
    const io = memoryIo();
    await saveChronicle(io, "g", "old", { episodes: { e1: episode } });
    const g = game("g", [party("old", 1), party("new", 2)]);
    expect(await partyById(io, g, "old")).toMatchObject({ party: { id: "old" }, isBegun: true });
    expect(await partyById(io, g, "gone")).toBeNull();
  });
});

describe("lastPlayedGame", () => {
  it("picks the game with the most recent save, past one that cannot be listed", async () => {
    const io = memoryIo();
    const a = game("a", [party("x", 5)]);
    const b = game("b", [party("y", 3), party("z", 9)]);
    expect((await lastPlayedGame(io, [a, game("broken", new Error("unreadable")), b]))?.id).toBe("b");
    expect(await lastPlayedGame(io, [game("empty", [])])).toBeNull();
  });
});

describe("closedGames", () => {
  it("lists the games running before and not now", () => {
    expect(closedGames(new Set(["a", "b"]), new Set(["b", "c"]))).toEqual(["a"]);
    expect(closedGames(new Set(), new Set(["a"]))).toEqual([]);
  });
});
