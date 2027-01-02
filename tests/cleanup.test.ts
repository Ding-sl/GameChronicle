import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadView } from "../src/core/chronicle";
import { cleanUp, planCleanUp } from "../src/core/cleanup";
import { createGames } from "../src/core/games";
import { createSkyrimModule } from "../src/core/games/skyrim";
import { savesWithoutEss } from "../src/core/games/skyrim/cleanup";
import { parseSaveName } from "../src/core/games/skyrim/saveFile";
import { canonicalChain, splitSessions } from "../src/core/timeline";
import type { GameModule, SaveInfo } from "../src/core/types";
import { warn } from "../src/core/warnings";
import { filesIo, plugin, record, save, sub, zstr } from "./skyrimFixtures";

const ID = "0A1B2C3D";
const LIVE = "S:\\Saves";
const BACKUP = "B:\\backups";
const COPIES = `${BACKUP}\\Brynja_${ID}`;
const SETTINGS = { documentsDir: "S:", backupRoot: BACKUP, gameDataDir: "D:\\Data" };

/** What src-tauri/src/copies.rs says of the names, in short. */
const COPY = /\\Brynja_[0-9A-F]{8}\\(saves\\Save\d+_\w+\.(ess|skse)|(saves|DialogueHistory)\\Save\d+_\w+\.(ess|skse|json)\.\d+-\d+\.tmp)$/;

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
  io.removableCopies = async (paths) => paths.filter((path) => COPY.test(path));
  return { io, game: createSkyrimModule(io, SETTINGS) };
}

const UNNEEDED = [
  copy(ORPHAN, ".skse"),
  ...[MIDDLE, ABANDONED].flatMap(({ base }) => [copy(base, ".ess"), copy(base, ".skse")]),
].sort();
const planned = async (...[io, game]: [ReturnType<typeof filesIo>, GameModule]) => [...(await planCleanUp(io, () => game, "en")).files.keys()].sort();
const outcome = (view: Awaited<ReturnType<typeof loadView>>) => view.episodes.map(({ saves, ...ep }) => ({ ...ep, saves: saves.map((s) => s.file) }));

describe("Skyrim clean-up", () => {
  it("removes middle and abandoned saves and script data without a save, and changes no episode", async () => {
    const { io, game } = setUp();
    const before = await loadView(io, game, ID, "en");
    expect(before.episodes).toHaveLength(3);
    const plan = await planCleanUp(io, () => game, "en");
    expect([...plan.files.keys()].sort()).toEqual(UNNEEDED);
    expect(plan.isIncomplete).toBe(false);
    expect(plan.files.get(copy(ORPHAN, ".skse"))).toBe("script data".length);

    expect(await cleanUp(io, () => game, plan, "en")).toBeNull();
    const after = await loadView(io, createSkyrimModule(io, SETTINGS), ID, "en");
    expect(outcome(after)).toEqual(outcome(before));
    expect(after.notes).toEqual(before.notes);
    // The game still has their script data: it is not copied again.
    expect(await game.backup(io, ID)).toMatchObject({ copied: 0 });
    expect((await planCleanUp(io, () => game, "en")).files.size).toBe(0);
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
      expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map(), isIncomplete: true });
    }
  });

  it("removes nothing when the quests and deaths of a save that stays cannot be read", async () => {
    // The end of the first session: its header can be read, not the rest.
    const { io, game } = setUp((files) => void (files[copy(SAVES[3].base, ".ess")] = SAVES[3].ess.slice(0, 150)));
    const [episode] = (await loadView(io, game, ID, "en")).episodes;
    expect(episode.isUnreadable).toBeUndefined();
    expect(episode.journalEnd ?? episode.deathsEnd).toBeUndefined();
    expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map(), isIncomplete: true });
  });

  it("removes nothing when a copy that stays can no longer be read, whatever still holds its content", async () => {
    const isDamaged = (i: number) => (files: Map<string, unknown>) => void files.set(copy(SAVES[i].base, ".ess"), SAVES[i].ess.slice(0, 150));
    for (const damage of [
      isDamaged(3), // the cache on disk has its quests and deaths
      isDamaged(SAVES.length - 1), // the game still has the same save
    ]) {
      const { io, game } = setUp();
      await loadView(io, game, ID, "en");
      expect([...io.files.keys()].some((path) => path.startsWith("A:\\cache\\"))).toBe(true);
      damage(io.files);
      expect(await planCleanUp(io, () => createSkyrimModule(io, SETTINGS), "en")).toEqual({ files: new Map(), isIncomplete: true });
    }
  });

  it("removes nothing when the quests cannot be compared", async () => {
    const { io } = setUp();
    const game = createSkyrimModule(io, { ...SETTINGS, gameDataDir: "D:\\Elsewhere" });
    expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map(), isIncomplete: true });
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

describe("Skyrim saves without their .ess", () => {
  /** The rule as it is written: every pair of saves compared, with the playtimes of the .ess and of the names. */
  function comparingAllPairs(saves: SaveInfo[], candidates: Set<string>): string[] {
    const rounded = (s: SaveInfo) => ({ ...s, playtimeSec: parseSaveName(s.file)!.playtimeSec });
    const cut = (a: SaveInfo, b: SaveInfo) => splitSessions(canonicalChain([a, b])).map((s) => s.length).join();
    const sessions = splitSessions(canonicalChain(saves));
    const ends = sessions.flatMap((s) => [s[0].file, s[s.length - 1].file]);
    const removed: string[] = [];
    for (const save of saves) {
      if (!candidates.has(save.file) || ends.includes(save.file) || save.realTimeMs >= sessions[sessions.length - 1][0].realTimeMs) continue;
      const isSame = (other: SaveInfo) => cut(other, save) === cut(other, rounded(save));
      const others = saves.filter((s) => s !== save);
      if (others.every((s) => isSame(s) && (!removed.includes(s.file) || isSame(rounded(s))))) removed.push(save.file);
    }
    return removed;
  }

  /** The same playthroughs at each run; between two saves, a few seconds to a minute and a half. */
  function playthroughs(seed: number) {
    let state = seed;
    const below = (n: number) => ((state = (state * 48271) % 2147483647) % n);
    return (count: number): SaveInfo[] => {
      let realSec = Date.UTC(2026, 10, 1) / 1000;
      let playtimeSec = 3600;
      return Array.from({ length: count }, (_, i) => {
        const played = below(90);
        const kind = below(10);
        if (kind < 6) [realSec, playtimeSec] = [realSec + played + below(3), playtimeSec + played];
        else if (kind < 8) [realSec, playtimeSec] = [realSec + played + 1200 + below(130) - 65, playtimeSec + played]; // about a break
        else if (kind < 9) [realSec, playtimeSec] = [realSec + below(4), playtimeSec - below(100)]; // played again from before
        else playtimeSec += below(3) - 1; // at the same second
        const clock = `${Math.floor(playtimeSec / 3600)}`.padStart(4, "0") + `${Math.floor(playtimeSec / 60) % 60}`.padStart(2, "0");
        return { file: `Save${i}_${ID}_0_4272796E6A61_Cell_${clock}_20261101000000_3_1`, realTimeMs: realSec * 1000, playtimeSec };
      });
    };
  }

  it("are those found by comparing every pair of saves", () => {
    const playthrough = playthroughs(7);
    let removed = 0;
    let kept = 0;
    for (let i = 0; i < 400; i++) {
      const saves = playthrough(2 + (i % 40));
      const candidates = new Set(saves.filter((_, n) => (n + i) % 7 !== 0).map((s) => s.file));
      const expected = comparingAllPairs(saves, candidates);
      expect([...savesWithoutEss(saves, candidates)]).toEqual(expected);
      removed += expected.length;
      kept += candidates.size - expected.length;
    }
    expect(Math.min(removed, kept)).toBeGreaterThan(1000);
  });

  it("are found at once among thousands of saves", () => {
    const saves = playthroughs(11)(20_000);
    const candidates = new Set(saves.map((s) => s.file));
    const start = performance.now();
    expect(savesWithoutEss(saves, candidates).size).toBeGreaterThan(1000);
    // Comparing every pair takes minutes.
    expect(performance.now() - start).toBeLessThan(3000);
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
      expect(await planCleanUp(io, () => naming(game, files), "en")).toEqual(nothing);
    }
  });

  it("removes nothing when a partie cannot be read in full", async () => {
    const { io, game } = setUp((files) => void (files[historyCopy(SAVES[3].base)] = "[{"));
    expect(await planCleanUp(io, () => naming(game, [copy(ORPHAN, ".skse")]), "en")).toEqual({ files: new Map(), isIncomplete: true });
  });

  it("asks again when the copies are no longer those the player saw", async () => {
    const { io, game } = setUp();
    const plan = await planCleanUp(io, () => game, "en");
    io.files.set(`${LIVE}\\${MIDDLE.base}.ess`, MIDDLE.ess);
    const next = await cleanUp(io, () => game, plan, "en");
    expect([...next!.files.keys()].sort()).toEqual(UNNEEDED.filter((path) => !path.includes(MIDDLE.base)));
    expect(io.files.has(copy(ORPHAN, ".skse"))).toBe(true);
  });

  it("asks again when only the sizes, or what could not be checked, are no longer those the player saw", async () => {
    const { io, game } = setUp();
    const plan = await planCleanUp(io, () => game, "en");
    expect(await cleanUp(io, () => game, { ...plan, isIncomplete: true }, "en")).toEqual(plan);
    io.files.set(copy(ORPHAN, ".skse"), new Uint8Array(5));
    const next = await cleanUp(io, () => game, plan, "en");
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

  it("never plans a file of the game's own folders, even one named like a copy", async () => {
    // The game's documents are in the backup folder, where its saves have the place and names of copies.
    const { io } = setUp();
    const own = `${BACKUP}\\Brynja_0A1B2C3E`;
    const game = createSkyrimModule(io, { ...SETTINGS, documentsDir: own });
    const left = `${own}\\Saves\\${MIDDLE.base}.ess.1234-1790000000000000000.tmp`;
    for (const path of [left, `${own}\\Saves\\${MIDDLE.base}.ess`]) io.files.set(path, MIDDLE.ess);
    const named = { ...game, unneededCopies: async () => ({ files: [`${own}\\Saves\\${MIDDLE.base}.ess`], liveSavesDir: `${own}\\Saves` }) };
    expect(await planCleanUp(io, () => named, "en")).toEqual({ files: new Map(), isIncomplete: true });
    // The other way round: the backup folder is in the game's documents.
    const around = createSkyrimModule(io, { ...SETTINGS, documentsDir: "B:\\" });
    expect((await planCleanUp(io, () => around, "en")).files.size).toBe(0);
  });

  it("removes nothing the recycle bin's guard would refuse, and says so before asking", async () => {
    const { io, game } = setUp();
    io.removableCopies = async (paths) => paths.filter((path) => !path.includes(MIDDLE.base));
    expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map(), isIncomplete: true });
  });

  it("sees a copy made again by a backup that stops at the first file it cannot copy", async () => {
    const { io, game } = setUp();
    const again = copy(MIDDLE.base, ".skse");
    const inTwoFiles: GameModule = {
      ...game,
      backup: async (io) => {
        const seen = { size: 1, mtimeMs: 0 };
        const isMade = (await io.copyFile("S:\\one", `${COPIES}\\one`, seen)) && (await io.copyFile("S:\\two", again, seen));
        return { copied: isMade ? 1 : 0, skipped: 0, backupDir: BACKUP };
      },
    };
    expect(await planCleanUp(io, () => inTwoFiles, "en")).toEqual({ files: new Map(), isIncomplete: true });
    expect(io.files.has(`${COPIES}\\one`)).toBe(false);
  });

  it("says that all was not checked when the parties cannot be listed in full", async () => {
    const { io, game } = setUp();
    const failure = new Error("damaged");
    const nothing = { files: new Map(), isIncomplete: true };
    expect(await planCleanUp(io, () => ({ ...game, listCharacters: async () => [] }), "en")).toEqual(nothing);
    expect(await planCleanUp(io, () => ({ ...game, listCharacters: () => Promise.reject(failure) }), "en")).toEqual(nothing);
    const warned = await planCleanUp(io, () => ({ ...game, listCharacters: async (io) => (warn("saves", "not read", failure), game.listCharacters(io)) }), "en");
    expect(warned.isIncomplete).toBe(true);
    expect([...warned.files.keys()].sort()).toEqual(UNNEEDED); // the parties listed are checked by themselves
  });

  it("lets the window answer before each reading of a partie", async () => {
    const { io, game } = setUp();
    let hasAnswered = false;
    const inTurns: boolean[] = [];
    const watched: GameModule = {
      ...naming(game, [copy(ORPHAN, ".skse")]),
      loadCharacter: async (...args) => {
        inTurns.push(hasAnswered);
        hasAnswered = false;
        const data = await game.loadCharacter(...args);
        setTimeout(() => (hasAnswered = true));
        return data;
      },
    };
    setTimeout(() => (hasAnswered = true));
    expect((await planCleanUp(io, () => watched, "en")).files.size).toBe(1);
    expect(inTurns).toEqual([true, true, true, true]);
  });

  it("writes nothing while it looks", async () => {
    const { io, game } = setUp();
    const before = new Map(io.files);
    await planCleanUp(io, () => game, "en");
    expect(io.files).toEqual(before);
  });

  it("removes what a copy cut short left more than a day ago, for a game that needs all its copies too", async () => {
    const nanos = (hoursAgo: number) => `${Date.now() - hoursAgo * 3_600_000}000000`;
    const old = `${copy(MIDDLE.base, ".ess")}.1234-${nanos(25)}.tmp`;
    const { io, game } = setUp((files) => {
      files[old] = "half";
      files[`${copy(MIDDLE.base, ".ess")}.1234-${nanos(1)}.tmp`] = "half";
      files[copy("draft", ".tmp")] = "not the app's";
      files[`${COPIES}\\saves\\report.txt.1234-${nanos(25)}.tmp`] = "not the app's";
    });
    const { unneededCopies: _rule, ...withoutRule } = game;
    expect(await planCleanUp(io, () => withoutRule, "en")).toEqual({ files: new Map([[old, 4]]), isIncomplete: false });
  });
});
