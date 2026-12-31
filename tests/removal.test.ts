import { describe, expect, it } from "vitest";
import {
  isAutoUpdated,
  newGameIds,
  withAutoUpdate,
  withGameRemoved,
  withGameRestored,
  withInstalledGameHidden,
} from "../src/core/activation";
import { LANGUAGES, type Localized } from "../src/core/language";
import { appDataPaths, deleteGameData, summarizeGameData } from "../src/core/removal";
import type { AppConfig } from "../src/core/store";
import type { GameModule } from "../src/core/types";
import { filesIo } from "./skyrimFixtures";

const GAME = "skyrim-se";
const BACKUP = "B:\\backups";

function setup() {
  const io = filesIo({
    "A:\\config.json": "{}",
    "A:\\skyrim-se\\0A1B2C3D\\notes.json": JSON.stringify({ e1: "Kept the axe.", e2: " " }),
    "A:\\skyrim-se\\0A1B2C3D\\todos.json": JSON.stringify({ items: [{ id: "t", text: "x", createdAt: "2026-12-01" }] }),
    "A:\\skyrim-se\\0A1B2C3D\\chronicle.json": JSON.stringify({ episodes: {} }),
    "A:\\import-backups\\skyrim-se\\safety-1.json": "{}",
    "A:\\import-backups\\control-resonant\\safety-1.json": "{}",
    "A:\\cache\\skyrim-se-names.json": "{}",
    "A:\\cache\\skyrim-se-journals-0A1B2C3D.json": "{}",
    "A:\\cache\\control-resonant-facts.json": "{}",
    [`${BACKUP}\\Brynja_0A1B2C3D\\saves\\a.ess`]: new Uint8Array(1000),
    [`${BACKUP}\\Brynja_0A1B2C3D\\DialogueHistory\\a.json`]: new Uint8Array(24),
    [`${BACKUP}\\notes.txt`]: "the user's own file",
  });
  const game: GameModule = {
    id: GAME,
    name: "Test",
    tagline: Object.fromEntries(LANGUAGES.map((l) => [l, ""])) as Localized,
    settingFields: [],
    resolveFolders: async () => ({ documentsDir: "S:\\Documents", gameDataDir: null, backupRoot: BACKUP }),
    detect: async () => true,
    listCharacters: async () => [],
    backup: async () => ({ copied: 0, skipped: 0, backupDir: "" }),
    backupFolders: async () => [`${BACKUP}\\Brynja_0A1B2C3D`],
    loadCharacter: async () => {
      throw new Error("unused");
    },
  };
  const trashed: string[][] = [];
  const spared: Record<string, string>[] = [];
  io.moveToTrash = async (paths, gameFolders) => {
    trashed.push(paths);
    spared.push(gameFolders);
  };
  return { io, game, trashed, spared };
}

describe("game deletion", () => {
  it("sums up what would be deleted", async () => {
    const { io, game } = setup();
    expect(await summarizeGameData(io, game)).toEqual({
      characters: 1,
      notes: 1,
      tasks: 1,
      backupFolders: [`${BACKUP}\\Brynja_0A1B2C3D`],
      backupBytes: 1024,
    });
  });

  it("lists only the game's own files in the app data", async () => {
    const { io } = setup();
    expect(await appDataPaths(io, GAME)).toEqual([
      "A:\\skyrim-se",
      "A:\\import-backups\\skyrim-se",
      "A:\\cache\\skyrim-se-names.json",
      "A:\\cache\\skyrim-se-journals-0A1B2C3D.json",
    ]);
  });

  it("sends the save copies to the recycle bin only when asked", async () => {
    const { io, game, trashed, spared } = setup();
    await deleteGameData(io, game, false);
    await deleteGameData(io, game, true);
    expect(trashed[0]).not.toContain(`${BACKUP}\\Brynja_0A1B2C3D`);
    expect(trashed[1]).toContain(`${BACKUP}\\Brynja_0A1B2C3D`);
    expect(trashed.flat()).not.toContain(BACKUP);
    // The recycle bin's guard is told where the game's own files are: a backup folder may overlap them.
    expect(spared).toEqual([{ documentsDir: "S:\\Documents" }, { documentsDir: "S:\\Documents" }]);
  });
});

describe("removed and hidden games in the config", () => {
  const config: AppConfig = {
    lastCharacter: { [GAME]: "0A1B2C3D", other: "x" },
    model: "sonnet",
    gameSettings: { [GAME]: { backupRoot: BACKUP } },
    enabledGames: [GAME, "other"],
  };

  it("forgets a deleted game's settings and keeps it out of the new games", () => {
    const removed = withGameRemoved(config, GAME);
    expect(removed.enabledGames).toEqual(["other"]);
    expect(removed.removedGames).toEqual([GAME]);
    expect(removed.gameSettings).toEqual({});
    expect(removed.lastCharacter).toEqual({ other: "x" });
    expect(newGameIds(removed, [], [GAME])).toEqual([]);
    expect(withGameRestored(removed, GAME).removedGames).toEqual([]);
  });

  it("writes chronicles on demand until the game's automatic update is turned on, and forgets it with the game", () => {
    expect(isAutoUpdated(config, GAME)).toBe(false);
    const on = withAutoUpdate(config, GAME, true);
    expect(isAutoUpdated(on, GAME)).toBe(true);
    expect(isAutoUpdated(on, "other")).toBe(false);
    expect(withAutoUpdate(on, GAME, true).autoUpdateGames).toEqual([GAME]);
    expect(isAutoUpdated(withAutoUpdate(on, GAME, false), GAME)).toBe(false);
    expect(isAutoUpdated(withGameRemoved(on, GAME), GAME)).toBe(false);
  });

  it("hides and shows unsupported games by name", () => {
    const hidden = withInstalledGameHidden(config, "Godot Engine", true);
    expect(hidden.hiddenInstalledGames).toEqual(["Godot Engine"]);
    expect(withInstalledGameHidden(hidden, "Godot Engine", false).hiddenInstalledGames).toEqual([]);
  });
});
