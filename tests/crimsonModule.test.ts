import { afterEach, describe, expect, it, vi } from "vitest";
import { planCleanUp } from "../src/core/cleanup";
import { createCrimsonModule } from "../src/core/games/crimson";
import { progressItems } from "../src/core/games/crimson/progress";
import { localSecondsToMs, type SaveProgress } from "../src/core/games/crimson/saveFile";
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
    const log = `${BACKUP}\\kliff\\copies.json`;
    const runs = await io.readText(log);
    expect(JSON.parse(runs!)).toHaveLength(1);
    const second = await game.backup(io, "kliff");
    expect([second.copied, second.skipped]).toEqual([0, 6]);
    // Nothing was made since: no run to tell apart.
    expect(await io.readText(log)).toBe(runs);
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

  it("tells apart what was played before and after a backup that failed", async () => {
    // The disk is full from the first copy on, or only after one save was copied.
    for (const failing of ["slot0", "slot1"]) {
      const { io, game } = setup();
      const full = {
        ...io,
        copyFile: async (...args: Parameters<typeof io.copyFile>) => {
          if (args[0].includes(`\\${failing}\\`)) throw new Error("disk full");
          return io.copyFile(...args);
        },
      };
      await expect(game.backup(full, "kliff")).rejects.toThrow("disk full");
      // The run that failed came before the later play.
      const log = `${BACKUP}\\kliff\\copies.json`;
      expect(JSON.parse((await io.readText(log))!)).toEqual([expect.any(Number)]);
      io.files.set(log, new TextEncoder().encode(JSON.stringify([(T0 + DAY) * 1000])));
      const later = T0 + 5 * DAY;
      for (const [path, data] of Object.entries(slot(`${SAVES}\\76500000000000000\\slot0`, later, 20_000_000))) io.files.set(path, data);
      await game.backup(io, "kliff");
      const data = await game.loadCharacter(io, "kliff");
      expect(data.saves.map((s) => s.file)).toEqual([`slot100_${T0 + 2 * HOUR + 60}`, `slot0_${later}`]);
    }
  });

  describe("saves told before they are copied", () => {
    afterEach(() => void vi.useRealTimers());
    /** The moment of a save made that many days after T0: the game writes the local time. */
    const momentOf = (days: number) => localSecondsToMs(T0 + days * DAY);
    const at = (days: number) => vi.setSystemTime(momentOf(days));
    const saved = (name: string, days: number) => slot(`${SAVES}\\76500000000000000\\${name}`, T0 + days * DAY, days * 1_000_000);

    it.each([
      ["the game may still be writing it", { mtimeMs: momentOf(2), isHeld: false }],
      ["another program holds it", { mtimeMs: 0, isHeld: true }],
      ["it is made during the copy of another one", null],
    ])("stay told apart from the next session: %s", async (_case, leftOut) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const { io, game } = setup();
      const play = (...saves: Record<string, Uint8Array>[]) => {
        for (const [path, data] of saves.flatMap(Object.entries)) io.files.set(path, data);
      };
      const told = async () => (await game.loadCharacter(io, "kliff")).saves.map((s) => s.file);
      at(1);
      await game.backup(io, "kliff");

      play(saved("slot0", 2));
      at(2 + 5 / DAY);
      const { copyFile, listDir } = io;
      if (leftOut) {
        io.listDir = async (dir) => (await listDir(dir)).map((e) => (dir.endsWith("slot0") ? { ...e, mtimeMs: leftOut.mtimeMs } : e));
        io.copyFile = async (src, dst, seen) => !(leftOut.isHeld && src.includes("slot0")) && copyFile(src, dst, seen);
      } else {
        io.copyFile = async (...args) => {
          play(saved("slot2", 2.01));
          at(2.02);
          return copyFile(...args);
        };
      }
      expect(await game.backup(io, "kliff")).toMatchObject({ copied: leftOut ? 0 : 2 });
      const before = await told();
      expect(before).toEqual([`slot100_${T0 + 2 * HOUR + 60}`, leftOut ? `slot0_${T0 + 2 * DAY}` : `slot2_${T0 + 2.01 * DAY}`]);

      Object.assign(io, { copyFile, listDir });
      play(saved("slot1", 2.5));
      at(2.6);
      await game.backup(io, "kliff");
      expect(await told()).toEqual([...before, `slot1_${T0 + 2.5 * DAY}`]);
    });
  });

  it("still says why a backup failed when its time cannot be written either", async () => {
    const { io, game } = setup();
    const full = { ...io, copyFile: () => Promise.reject(new Error("disk full")), writeText: () => Promise.reject(new Error("no log")) };
    await expect(game.backup(full, "kliff")).rejects.toThrow("disk full");
  });

  it.each([
    ["at the start of a run that fails", "start", true],
    ["at the start of a run that goes on", "start", false],
    ["from a copy that fails until the log is written", "copy", true],
    ["as the log of a run is read again", "log", false],
  ])("keeps the times of the earlier runs when the backup folder is out of reach %s", async (_case, when, isFailing) => {
    const { io, game } = setup();
    await game.backup(io, "kliff");
    const log = `${BACKUP}\\kliff\\copies.json`;
    const before: unknown[] = JSON.parse((await io.readText(log))!);
    for (const [path, data] of Object.entries(slot(`${SAVES}\\76500000000000000\\slot0`, T0 + 2 * DAY, 20_000_000))) io.files.set(path, data);
    let isAway = when === "start";
    let isCopied = false;
    const comingBack = {
      ...io,
      exists: async (path: string) => !(isAway && path.startsWith(BACKUP)) && io.exists(path),
      readText: async (path: string) => ((isAway || (when === "log" && isCopied)) && path === log ? null : io.readText(path)),
      copyFile: async (...args: Parameters<typeof io.copyFile>) => {
        isAway = when === "copy";
        isCopied = true;
        if (isFailing) throw new Error("network drive");
        return io.copyFile(...args);
      },
    };
    await game.backup(comingBack, "kliff").catch(() => {});
    expect(JSON.parse((await io.readText(log))!)).toEqual([...before, expect.any(Number)]);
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

  /** The game's files with the dates given by the end of their path; the others are old. */
  function datedIo(io: ReturnType<typeof filesIo>, dates: Record<string, number>) {
    const { listDir } = io;
    io.listDir = async (dir) =>
      (await listDir(dir)).map((e) => ({ ...e, mtimeMs: Object.entries(dates).find(([end]) => `${dir}\\${e.name}`.endsWith(end))?.[1] ?? 0 }));
  }

  it("leaves aside the clock of a save read between the two files the game writes", async () => {
    const { io, game } = setup();
    const dir = `${SAVES}\\76500000000000000\\slot0`;
    await game.backup(io, "kliff");
    const before = `slot100_${T0 + 2 * HOUR + 60}`;
    const dates: Record<string, number> = { "slot0\\lobby.save": Date.now() };
    datedIo(io, dates);
    io.files.set(`${dir}\\lobby.save`, lobbyFile(T0 + 5 * DAY));
    // The former save of the slot is older than the one of slot100: its clock would hide that one.
    expect((await game.loadCharacter(io, "kliff")).saves.map((s) => [s.file, s.gameClockSec])).toEqual([
      [before, 9100],
      [`slot0_${T0 + 5 * DAY}`, undefined],
    ]);
    io.files.set(`${dir}\\save.save`, saveFile({ fieldTimeMs: 20_000_000 }));
    dates["slot0\\save.save"] = Date.now();
    expect((await game.loadCharacter(io, "kliff")).saves.map((s) => [s.file, s.gameClockSec])).toEqual([
      [before, 9100],
      [`slot0_${T0 + 5 * DAY}`, 20_000],
    ]);
  });

  it("reads the clock of a copy at once, whose lobby is written last too", async () => {
    const { io, game } = setup();
    await game.backup(io, "kliff");
    datedIo(io, { "-save.save": Date.now() - 1, "-lobby.save": Date.now() });
    expect((await game.loadCharacter(io, "kliff")).saves.map((s) => s.gameClockSec)).toEqual([9100]);
  });

  it("reads the clock again when the save changed after its lobby, and trusts files left alone in any order", async () => {
    const { io, game } = setup();
    const id = `slot100_${T0 + 2 * HOUR + 60}`;
    const dates: Record<string, number> = {};
    datedIo(io, dates);
    const clockOf = async () => (await game.loadCharacter(io, "kliff")).saves.map((s) => [s.file, s.gameClockSec]);
    // Long ago, or by a clock that was ahead.
    for (const date of [Date.now() - 60_000, Date.now() + DAY * 1000]) {
      dates["slot100\\lobby.save"] = date;
      expect(await createCrimsonModule(io, { saveDir: SAVES, gameDir: "M:\\none", backupRoot: BACKUP }).loadCharacter(io, "kliff")).toMatchObject({ saves: [{ gameClockSec: 9100 }] });
    }
    expect(await clockOf()).toEqual([[id, 9100]]);
    io.files.set(`${SAVES}\\76500000000000000\\slot100\\save.save`, saveFile({ fieldTimeMs: 9_500_000 }));
    dates["slot100\\save.save"] = Date.now();
    expect(await clockOf()).toEqual([[id, 9500]]);
  });

  describe("clean-up", () => {
    /** Two runs of copies: three states of the prologue, then two of the play that followed. */
    async function copiedTwice() {
      const { io, game } = setup();
      await game.backup(io, "kliff");
      const later = T0 + 2.5 * DAY;
      for (const [slotName, at, clock] of [["slot0", later, 20_000_000], ["slot1", later + 60, 21_000_000]] as const) {
        for (const [path, data] of Object.entries(slot(`${SAVES}\\76500000000000000\\${slotName}`, at, clock))) io.files.set(path, data);
      }
      await game.backup(io, "kliff");
      // The first run came before the later play.
      io.files.set(`${BACKUP}\\kliff\\copies.json`, new TextEncoder().encode(JSON.stringify([(T0 + DAY) * 1000, Date.now()])));
      // Without archives here: what each save says is told by its own id.
      const readProgress: typeof game.readProgress = async (_io, _id, files) => new Map(files.map((f) => [f, [{ id: f, text: f }]]));
      return { io, game: { ...game, readProgress }, later };
    }
    const copyOf = (id: string) => [`${BACKUP}\\kliff\\${id}-save.save`, `${BACKUP}\\kliff\\${id}-lobby.save`];

    it("removes the earlier states of a run once the game has replaced them", async () => {
      const { io, game, later } = await copiedTwice();
      // The game still has slot100 and the two later saves.
      expect([...(await planCleanUp(io, () => game, "en")).files.keys()].sort()).toEqual(
        [...copyOf(`slot0_${T0 + 2 * HOUR}`), ...copyOf(`slot1_${T0}`)].sort(),
      );
      for (const path of [...io.files.keys()].filter((p) => p.startsWith(SAVES))) io.files.delete(path);
      // Without its folder, the game may still have them all, on a drive that is not there.
      expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map(), isIncomplete: true });
      io.files.set(`${SAVES}\\settings.ini`, new Uint8Array(1));
      const plan = await planCleanUp(io, () => game, "en");
      expect(plan.isIncomplete).toBe(false);
      expect([...plan.files.keys()]).toContain(copyOf(`slot0_${later}`)[0]);
      expect([...plan.files.keys()]).not.toContain(copyOf(`slot1_${later + 60}`)[0]);
      expect([...plan.files.keys()]).not.toContain(copyOf(`slot100_${T0 + 2 * HOUR + 60}`)[0]);
    });

    it("removes nothing while a slot of the game cannot be identified", async () => {
      for (const isMissing of [false, true]) {
        const { io, game } = await copiedTwice();
        const lobby = `${SAVES}\\76500000000000000\\slot1\\lobby.save`;
        // The newest state goes back to the first one, whose copy is one of those that could go.
        for (const [path, data] of Object.entries(slot(`${SAVES}\\76500000000000000\\slot1`, T0, 5_000_000))) io.files.set(path, data);
        expect([...(await planCleanUp(io, () => game, "en")).files.keys()]).not.toContain(copyOf(`slot1_${T0}`)[0]);
        if (isMissing) io.files.delete(lobby);
        else io.files.set(lobby, new Uint8Array(4));
        expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map(), isIncomplete: true });
        await expect(game.unneededCopies!(io, "kliff", "en")).rejects.toThrow("cannot be identified");
      }
    });

    it("remembers that runs were lost when the copies go on after a damaged or missing log", async () => {
      const log = `${BACKUP}\\kliff\\copies.json`;
      for (const damage of ["[", null]) {
        const { io, game } = await copiedTwice();
        if (damage) io.files.set(log, new TextEncoder().encode(damage));
        else io.files.delete(log);
        for (const [path, data] of Object.entries(slot(`${SAVES}\\76500000000000000\\slot1`, T0 + 3 * DAY, 22_000_000))) io.files.set(path, data);
        expect(await game.backup(io, "kliff")).toMatchObject({ copied: 2 });
        expect(JSON.parse((await io.readText(log))!)).toEqual([null, expect.any(Number)]);
        expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map(), isIncomplete: true });
        // The episodes that follow are still told apart.
        for (const [path, data] of Object.entries(slot(`${SAVES}\\76500000000000000\\slot1`, T0 + 4 * DAY, 23_000_000))) io.files.set(path, data);
        await game.backup(io, "kliff");
        expect(JSON.parse((await io.readText(log))!)).toEqual([null, expect.any(Number), expect.any(Number)]);
      }
    });

    it("copies nothing while the log cannot be opened, and leaves it as it is", async () => {
      const { io, game } = await copiedTwice();
      for (const [path, data] of Object.entries(slot(`${SAVES}\\76500000000000000\\slot1`, T0 + 3 * DAY, 22_000_000))) io.files.set(path, data);
      const before = new Map(io.files);
      const locked = { ...io, readText: () => Promise.reject(new Error("locked")) };
      await expect(game.backup(locked, "kliff")).rejects.toThrow("locked");
      expect(io.files).toEqual(before);
    });

    it("removes nothing when the runs cannot be told apart, or the state to keep cannot be read", async () => {
      const { io, game } = await copiedTwice();
      const log = `${BACKUP}\\kliff\\copies.json`;
      const whole = io.files.get(log)!;
      const future = Date.now() + DAY * 1000;
      const first = (T0 + DAY) * 1000;
      // The last one lacks the run that made the later copies.
      for (const text of ["[", "{}", "[]", '["yesterday", 1]', "[1e309]", `[${first}, 1e309]`, `[-1, ${first}]`, `[${first}, ${future}]`, `[${first}.5, ${Date.now()}]`, `[${first}]`]) {
        io.files.set(log, new TextEncoder().encode(text));
        expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map(), isIncomplete: true });
      }
      io.files.delete(log);
      expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map(), isIncomplete: true });
      io.files.set(log, whole);
      io.files.set(copyOf(`slot100_${T0 + 2 * HOUR + 60}`)[0], new Uint8Array(4));
      const fresh = createCrimsonModule(io, { saveDir: SAVES, gameDir: "M:\\none", backupRoot: BACKUP });
      expect((await fresh.unneededCopies!(io, "kliff", "en")).files).toEqual([]);
    });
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
