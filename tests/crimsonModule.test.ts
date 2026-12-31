import { describe, expect, it } from "vitest";
import { createCrimsonModule } from "../src/core/games/crimson";
import { progressItems } from "../src/core/games/crimson/progress";
import type { SaveProgress } from "../src/core/games/crimson/saveFile";
import { TEXT, type GameTexts, type TableName } from "../src/core/games/crimson/texts";
import { buildEpisodes } from "../src/core/timeline";
import { lobbyFile, saveFile } from "./crimsonFixtures";
import { filesIo, replaceAsCopied } from "./skyrimFixtures";

const SAVES = "S:\\save";
const BACKUP = "B:\\backup";
const HOUR = 3600;
const DAY = 24 * HOUR;
/** Local wall-clock seconds of the first fictional save, days before the tests' backup runs. */
const T0 = Math.floor(Date.now() / 1000) - 3 * DAY;

function slot(dir: string, localSeconds: number, fieldTimeMs: number) {
  return {
    [`${dir}\\save.save`]: saveFile({ fieldTimeMs }),
    [`${dir}\\lobby.save`]: lobbyFile(localSeconds),
  };
}

function setup(extra: Record<string, Uint8Array | string> = {}) {
  const io = filesIo({
    // One account folder, like the game's.
    ...slot(`${SAVES}\\76500000000000000\\slot0`, T0 + 2 * HOUR, 9_000_000),
    ...slot(`${SAVES}\\76500000000000000\\slot1`, T0, 5_000_000),
    ...slot(`${SAVES}\\76500000000000000\\slot100`, T0 + 2 * HOUR + 60, 9_100_000),
    ...extra,
  });
  const game = createCrimsonModule(io, { saveDir: SAVES, gameDir: "M:\\none", backupRoot: BACKUP });
  return { io, game };
}

describe("Crimson Desert module", () => {
  it("lists one partie, Kliff, for every slot", async () => {
    const { io, game } = setup();
    const characters = await game.listCharacters(io);
    expect(characters.map((c) => [c.id, c.name, c.saveCount, c.level])).toEqual([["kliff", "Kliff", 3, undefined]]);
  });

  it("tells everything before the first copy as one prologue, without playtime", async () => {
    const { io, game } = setup();
    const data = await game.loadCharacter(io, "kliff");
    expect(data.saves.map((s) => [s.file, s.playtimeSec, s.gameClockSec])).toEqual([[`slot100_${T0 + 2 * HOUR + 60}`, undefined, 9100]]);
    const episodes = buildEpisodes(data);
    expect(episodes).toHaveLength(1);
    expect(episodes[0].playtimeStartSec).toBeUndefined();
  });

  it("copies each save once, lobby last, and logs the run", async () => {
    const { io, game } = setup();
    const first = await game.backup(io, "kliff");
    expect(first.copied).toBe(6);
    expect(io.files.has(`${BACKUP}\\kliff\\slot1_${T0}-save.save`)).toBe(true);
    expect(io.files.has(`${BACKUP}\\kliff\\slot1_${T0}-lobby.save`)).toBe(true);
    const runs = JSON.parse(new TextDecoder().decode(io.files.get(`${BACKUP}\\kliff\\copies.json`)));
    expect(runs).toHaveLength(1);
    const second = await game.backup(io, "kliff");
    expect([second.copied, second.skipped]).toEqual([0, 6]);
    expect(await game.backupFolders(io)).toEqual([`${BACKUP}\\kliff`]);
  });

  it("makes a save's copy again when the game replaced it meanwhile, or when it was cut short", async () => {
    const { io, game } = setup();
    const copy = `${BACKUP}\\kliff\\slot1_${T0}-lobby.save`;
    replaceAsCopied(io, "slot1\\save.save");
    expect(await game.backup(io, "kliff")).toMatchObject({ copied: 4, skipped: 2 });
    expect(io.files.has(copy)).toBe(false);
    expect(await game.backup(io, "kliff")).toMatchObject({ copied: 2, skipped: 4 });

    const whole = io.files.get(copy)!;
    io.files.set(copy, whole.subarray(0, 20));
    expect(await game.backup(io, "kliff")).toMatchObject({ copied: 2, skipped: 4 });
    expect(io.files.get(copy)).toEqual(whole);
  });

  it("makes one episode per backup run after the prologue, from the newest save of each", async () => {
    const { io, game } = setup();
    await game.backup(io, "kliff");
    // The game then overwrites slot0 with a later save, not copied yet.
    const later = T0 + 5 * DAY;
    io.files.set(`${SAVES}\\76500000000000000\\slot0\\save.save`, saveFile({ fieldTimeMs: 20_000_000 }));
    io.files.set(`${SAVES}\\76500000000000000\\slot0\\lobby.save`, lobbyFile(later));
    const data = await game.loadCharacter(io, "kliff");
    expect(data.saves.map((s) => s.file)).toEqual([`slot100_${T0 + 2 * HOUR + 60}`, `slot0_${later}`]);
    expect(data.character.saveCount).toBe(4);
    expect(buildEpisodes(data).map((e) => e.number)).toEqual([1, 2]);
  });

  it("keeps the earlier episodes when the game's new saves cannot be read", async () => {
    const { io, game } = setup();
    await game.backup(io, "kliff");
    const dir = `${SAVES}\\76500000000000000\\slot0`;
    io.files.set(`${dir}\\save.save`, new TextEncoder().encode("a new format"));
    io.files.set(`${dir}\\lobby.save`, lobbyFile(T0 + 5 * DAY));
    const episodes = buildEpisodes(await game.loadCharacter(io, "kliff"));
    expect(episodes.map((e) => [e.id, e.isUnreadable])).toEqual([
      [`slot100_${T0 + 2 * HOUR + 60}`, undefined],
      [`slot0_${T0 + 5 * DAY}`, true],
    ]);
  });

  it("fails clearly without any save", async () => {
    const io = filesIo({});
    const game = createCrimsonModule(io, { saveDir: SAVES, gameDir: "M:\\none", backupRoot: BACKUP });
    expect(await game.listCharacters(io)).toEqual([]);
    await expect(game.loadCharacter(io, "kliff")).rejects.toMatchObject({ info: { code: "noSaves" } });
  });
});

/** Game texts for a few fictional records. */
function fakeTexts(): GameTexts {
  const texts: Record<string, [number, string][]> = {
    "missioninfo:11": [[TEXT.missionName, "Reach the cabin"]],
    "missioninfo:12": [
      [TEXT.missionName, "The Cabin"],
      [TEXT.missionSummary, "You found Brynja at the cabin.<br/>She was safe."],
    ],
    "missioninfo:21": [[TEXT.missionName, "Ask around"]],
    "questinfo:1": [[TEXT.questName, "First Steps"]],
    "questinfo:2": [[TEXT.questName, "Rumours"]],
    "questinfo:3": [[TEXT.questName, "Untouched"]],
    "knowledgeinfo:500": [
      [TEXT.knowledgeName, "Brynja"],
      [TEXT.knowledgeDescription, "A scout of the band."],
    ],
    "knowledgeinfo:501": [[TEXT.knowledgeName, "Quick slots"]],
  };
  const questOf: Record<number, number> = { 11: 1, 12: 1, 21: 2 };
  return {
    texts: (table: TableName, key: number) => new Map(texts[`${table}:${key}`] ?? []),
    questOfMission: (key) => questOf[key],
    internalName: (table, key) => (table === "knowledgeinfo" && key === 501 ? "Knowledge_MainMenuView_QuickSlot" : "Knowledge_X"),
  };
}

describe("Crimson Desert progress", () => {
  const save: SaveProgress = {
    missions: [
      { key: 12, state: 5, branchedTime: 1, completedTime: 30 },
      { key: 11, state: 5, branchedTime: 1, completedTime: 20 },
      { key: 21, state: 5, branchedTime: 30, completedTime: 40 },
      { key: 99, state: 5, completedTime: 50 }, // no name: left out
      { key: 13, state: 2, branchedTime: 1 },
    ],
    quests: [
      { key: 1, state: 5, completedTime: 30 },
      { key: 2, state: 2, branchedTime: 30 },
      { key: 3, state: 3, branchedTime: 1 }, // no mission done: not the player's
      { key: 4, state: 5, completedTime: 1 }, // internal quest without a name
    ],
    knowledge: [
      { key: 501, learnedTime: 5 },
      { key: 500, learnedTime: 9 },
    ],
  };

  it("lists completed missions and quests in the game's order, then quests under way, then knowledge", () => {
    expect(progressItems(save, fakeTexts())).toEqual([
      { id: "mission:11", text: "Step completed: «Reach the cabin» (quest «First Steps»)" },
      {
        id: "mission:12",
        text: "Mission completed: «The Cabin» (quest «First Steps»)",
        detail: "You found Brynja at the cabin. She was safe.",
      },
      { id: "quest:1", text: "Quest completed: «First Steps»" },
      { id: "mission:21", text: "Step completed: «Ask around» (quest «Rumours»)" },
      { id: "quest-active:2", text: "Quest under way: «Rumours»", isOngoing: true },
      { id: "knowledge:500", text: "Learned about: Brynja", detail: "A scout of the band." },
    ]);
  });
});
