import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadView } from "../src/core/chronicle";
import { cleanUp, planCleanUp } from "../src/core/cleanup";
import { createGames } from "../src/core/games";
import { createSkyrimModule } from "../src/core/games/skyrim";
import type { GameModule } from "../src/core/types";
import { filesIo, plugin, record, save, sub, zstr } from "./skyrimFixtures";

const ID = "0A1B2C3D";
const LIVE = "S:\\Saves";
const BACKUP = "B:\\backups";
const COPIES = `${BACKUP}\\Brynja_${ID}`;
const SETTINGS = { documentsDir: "S:", backupRoot: BACKUP, gameDataDir: "D:\\Data" };

interface TestSave {
  base: string;
  ess: Uint8Array;
}

/** A save on that day of December, `at` being "hhmm", after `playtime` ("hhh.mm.ss"). */
function testSave(n: number, day: number, at: string, playtime: string): TestSave {
  const [h, m] = playtime.split(".");
  const base = `Save${n}_${ID}_0_4272796E6A61_Cell_${h.padStart(4, "0")}${m}_202612${String(day).padStart(2, "0")}${at}00_3_1`;
  return { base, ess: save({ plugins: ["Skyrim.esm"], playtime }) };
}

const history = (count: number) =>
  JSON.stringify(Array.from({ length: count }, (_, i) => ({ time: 20107181200 + i, id: [66, 191, i], lines: [{ line: `Line ${i}`, wav: "" }] })));

/** A session of three saves and one abandoned, another whose seconds matter, then the last one. */
const MIDDLE = testSave(2, 1, "1010", "001.10.20");
const ABANDONED = testSave(3, 1, "1015", "001.30.00");
/** Abandoned by twenty seconds: its name alone, to the minute, would bring it back. */
const CLOSE = testSave(6, 2, "1018", "002.20.50");
const LAST_SESSION = [testSave(8, 3, "1000", "003.00.10"), testSave(9, 3, "1010", "003.10.10"), testSave(10, 3, "1020", "003.20.10")];
const SAVES = [
  testSave(1, 1, "1000", "001.00.10"), MIDDLE, ABANDONED, testSave(4, 1, "1020", "001.20.30"),
  testSave(5, 2, "1010", "002.10.10"), CLOSE, testSave(7, 2, "1020", "002.20.30"),
  ...LAST_SESSION,
];
const ORPHAN = testSave(0, 1, "0900", "000.30.00").base;

const copy = (base: string, ext: string) => `${COPIES}\\saves\\${base}${ext}`;
const historyCopy = (base: string) => `${COPIES}\\DialogueHistory\\${base}.json`;

/** Everything copied; the game only has the last session left, and every .skse, which it never deletes. */
function setUp(change: (files: Record<string, Uint8Array | string>) => void = () => {}) {
  const files: Record<string, Uint8Array | string> = {
    "D:\\Data\\Skyrim.esm": plugin([], 0, record("NPC_", 0x200, sub("FULL", zstr("Sigurd")))),
    [`A:\\skyrim-se\\${ID}\\notes.json`]: JSON.stringify({ [SAVES[0].base]: "Kept the axe." }),
    [copy(ORPHAN, ".skse")]: "script data",
    [`${LIVE}\\${ORPHAN}.skse`]: "script data",
  };
  SAVES.forEach(({ base, ess }, i) => {
    files[copy(base, ".ess")] = ess;
    files[copy(base, ".skse")] = "script data";
    files[historyCopy(base)] = history(i + 1);
    files[`${LIVE}\\${base}.skse`] = "script data";
  });
  for (const { base, ess } of LAST_SESSION) files[`${LIVE}\\${base}.ess`] = ess;
  change(files);
  const io = filesIo(files);
  io.moveToTrash = async (paths) => paths.forEach((path) => io.files.delete(path));
  return { io, game: createSkyrimModule(io, SETTINGS) };
}

const UNNEEDED = [
  copy(ORPHAN, ".skse"),
  ...[MIDDLE, ABANDONED].flatMap(({ base }) => [copy(base, ".ess"), copy(base, ".skse")]),
].sort();
const planned = async (...[io, game]: [ReturnType<typeof filesIo>, GameModule]) => [...(await planCleanUp(io, game, "en")).files.keys()].sort();
const outcome = (view: Awaited<ReturnType<typeof loadView>>) => view.episodes.map(({ saves, ...ep }) => ({ ...ep, saves: saves.map((s) => s.file) }));

describe("Skyrim clean-up", () => {
  it("removes middle and abandoned saves and script data without a save, and changes no episode", async () => {
    const { io, game } = setUp();
    const before = await loadView(io, game, ID, "en");
    expect(before.episodes).toHaveLength(3);
    const plan = await planCleanUp(io, game, "en");
    expect([...plan.files.keys()].sort()).toEqual(UNNEEDED);
    expect(plan.isIncomplete).toBe(false);
    expect(plan.files.get(copy(ORPHAN, ".skse"))).toBe("script data".length);

    expect(await cleanUp(io, game, plan, "en")).toBeNull();
    const after = await loadView(io, createSkyrimModule(io, SETTINGS), ID, "en");
    expect(outcome(after)).toEqual(outcome(before));
    expect(after.notes).toEqual(before.notes);
    // The game still has their script data: it is not copied again.
    expect(await game.backup(io, ID)).toMatchObject({ copied: 0 });
    expect((await planCleanUp(io, game, "en")).files.size).toBe(0);
  });

  it("keeps a save the game still has, or whose dialogue history is not copied", async () => {
    const others = UNNEEDED.filter((path) => !path.includes(MIDDLE.base));
    for (const change of [
      (files: Record<string, Uint8Array | string>) => void (files[`${LIVE}\\profile\\${MIDDLE.base.replace("Save", "SAVE")}.ESS`] = MIDDLE.ess),
      (files: Record<string, Uint8Array | string>) => {
        files[`${LIVE}\\DialogueHistory\\${MIDDLE.base}.json`] = files[historyCopy(MIDDLE.base)];
        delete files[historyCopy(MIDDLE.base)];
      },
    ]) {
      const { io, game } = setUp(change);
      expect(await planned(io, game)).toEqual(others);
    }
  });

  it("removes nothing when a save or a history cannot be read, even one no episode ends on", async () => {
    for (const [path, content] of [[historyCopy(MIDDLE.base), "[{"], [copy(MIDDLE.base, ".ess"), "damaged"]]) {
      const { io, game } = setUp((files) => void (files[path] = content));
      expect(await planCleanUp(io, game, "en")).toEqual({ files: new Map(), isIncomplete: true });
    }
  });

  it("removes nothing when the quests and deaths of a save that stays cannot be read", async () => {
    // The end of the first session: its header can be read, not the rest.
    const { io, game } = setUp((files) => void (files[copy(SAVES[3].base, ".ess")] = SAVES[3].ess.slice(0, 150)));
    const [episode] = (await loadView(io, game, ID, "en")).episodes;
    expect(episode.isUnreadable).toBeUndefined();
    expect(episode.journalEnd ?? episode.deathsEnd).toBeUndefined();
    expect(await planCleanUp(io, game, "en")).toEqual({ files: new Map(), isIncomplete: true });
  });

  it("removes nothing when the quests cannot be compared", async () => {
    const { io } = setUp();
    const game = createSkyrimModule(io, { ...SETTINGS, gameDataDir: "D:\\Elsewhere" });
    expect(await planCleanUp(io, game, "en")).toEqual({ files: new Map(), isIncomplete: true });
  });

  it("still copies the script data of a save that is only copied, or only in the game", async () => {
    const { io, game } = setUp((files) => {
      delete files[copy(MIDDLE.base, ".skse")];
      delete files[copy(LAST_SESSION[0].base, ".skse")];
      delete files[copy(ORPHAN, ".skse")];
    });
    expect(await game.backup(io, ID)).toMatchObject({ copied: 2 });
    expect(io.files.has(copy(MIDDLE.base, ".skse"))).toBe(true);
    expect(io.files.has(copy(ORPHAN, ".skse"))).toBe(false);
  });
});

describe("clean-up", () => {
  /** Skyrim, but for what its module would remove. */
  const naming = (game: GameModule, files: string[]): GameModule => ({
    ...game,
    unneededCopies: async () => ({ files, liveSavesDir: LIVE }),
  });

  it("removes nothing when a story would change, or when the next backup would undo it", async () => {
    const { io, game } = setUp();
    const nothing = { files: new Map(), isIncomplete: true };
    const [first] = SAVES;
    for (const files of [
      [copy(first.base, ".ess"), historyCopy(first.base)], // the episode's id
      [copy(SAVES[3].base, ".ess")], // its quests, deaths and playtime
      [copy(LAST_SESSION[1].base, ".ess")], // still in the game
      [historyCopy(MIDDLE.base)],
      [`A:\\skyrim-se\\${ID}\\notes.json`],
      [`${LIVE}\\${ORPHAN}.skse`],
    ]) {
      expect(await planCleanUp(io, naming(game, files), "en")).toEqual(nothing);
    }
  });

  it("removes nothing when a partie cannot be read in full", async () => {
    const { io, game } = setUp((files) => void (files[historyCopy(SAVES[3].base)] = "[{"));
    expect(await planCleanUp(io, naming(game, [copy(ORPHAN, ".skse")]), "en")).toEqual({ files: new Map(), isIncomplete: true });
  });

  it("asks again when the copies are no longer those the player saw", async () => {
    const { io, game } = setUp();
    const plan = await planCleanUp(io, game, "en");
    io.files.set(`${LIVE}\\${MIDDLE.base}.ess`, MIDDLE.ess);
    const next = await cleanUp(io, game, plan, "en");
    expect([...next!.files.keys()].sort()).toEqual(UNNEEDED.filter((path) => !path.includes(MIDDLE.base)));
    expect(io.files.has(copy(ORPHAN, ".skse"))).toBe(true);
  });

  it("asks again when only the sizes, or what could not be checked, are no longer those the player saw", async () => {
    const { io, game } = setUp();
    const plan = await planCleanUp(io, game, "en");
    expect(await cleanUp(io, game, { ...plan, isIncomplete: true }, "en")).toEqual(plan);
    io.files.set(copy(ORPHAN, ".skse"), new Uint8Array(5));
    const next = await cleanUp(io, game, plan, "en");
    expect([...next!.files.keys()]).toEqual([...plan.files.keys()]);
    expect(next!.files.get(copy(ORPHAN, ".skse"))).toBe(5);
    expect(io.files.has(copy(ORPHAN, ".skse"))).toBe(true);
  });

  it("has the names of every module's copies known to the recycle bin's guard", () => {
    const guard = readFileSync(new URL("../src-tauri/src/copies.rs", import.meta.url), "utf8");
    const games = createGames(filesIo({}), { gameSettings: {} } as Parameters<typeof createGames>[1]);
    const withRule = games.filter((game) => game.unneededCopies).map((game) => game.id);
    expect(withRule).not.toEqual([]);
    expect(withRule.filter((id) => !guard.includes(`game: "${id}"`))).toEqual([]);
  });

  it("writes nothing while it looks", async () => {
    const { io, game } = setUp();
    const before = new Map(io.files);
    await planCleanUp(io, game, "en");
    expect(io.files).toEqual(before);
  });

  it("removes what a copy cut short left more than a day ago, for a game that needs all its copies too", async () => {
    const nanos = (hoursAgo: number) => `${Date.now() - hoursAgo * 3_600_000}000000`;
    const old = `${copy(MIDDLE.base, ".ess")}.1234-${nanos(25)}.tmp`;
    const { io, game } = setUp((files) => {
      files[old] = "half";
      files[`${copy(MIDDLE.base, ".ess")}.1234-${nanos(1)}.tmp`] = "half";
      files[copy("draft", ".tmp")] = "not the app's";
    });
    const { unneededCopies: _rule, ...withoutRule } = game;
    expect(await planCleanUp(io, withoutRule, "en")).toEqual({ files: new Map([[old, 4]]), isIncomplete: false });
  });
});
