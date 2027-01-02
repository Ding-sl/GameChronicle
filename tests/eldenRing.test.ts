import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createEldenRingModule } from "../src/core/games/eldenring";
import { md5 } from "../src/core/games/eldenring/md5";
import { readSaveFile, readSlotState, type KnownStates } from "../src/core/games/eldenring/saveFile";
import { FLAG_BLOCKS } from "../src/core/games/eldenring/tables/flagBlocks";
import { BOSSES } from "../src/core/games/eldenring/tables/bosses";
import { GRACES } from "../src/core/games/eldenring/tables/graces";
import { buildEpisodes } from "../src/core/timeline";
import { FIRST_SLOT_AT, LIST_CHECKSUM_AT, saveFile, slotBytes, steamStats, type SlotFixture } from "./eldenRingFixtures";
import { filesIo } from "./skyrimFixtures";

const HOUR = 3600;
const DAY = 24 * HOUR;
const T0 = Math.floor(Date.now() / 1000) - 60 * DAY;
const SAVES = "S:\\EldenRing";
/** Ends like the account of the saves, 4242, in its lower 32 bits. */
const ACCOUNT = `${SAVES}\\4294971538`;
const OTHER_ACCOUNT = `${SAVES}\\5151`;
const BACKUP = "B:\\backup";
const CACHE = "A:\\cache\\elden-ring-saves.read.json";
const STEAM_STATS = "C:\\Program Files (x86)\\Steam\\appcache\\stats\\UserGameStats_4242_1245620.bin";
const STEAM_APPS = { "C:\\Program Files (x86)\\Steam\\steamapps\\libraryfolders.vdf": '"path" "C:\\\\Program Files (x86)\\\\Steam"' };

const GODRICK = 10000800;
const MARGIT = 10000850;
const RENNALA = 14000800;
/** Graces: Gatefront is in the open world, the other in a castle. */
const GRACE = GRACES[0][0];
const DAGGER = 0x000f4240;
const BLACK_KNIFE = 0x000f6950;
const LONG_REGIONS = Array.from({ length: 25 }, (_, i) => 6100000 + i);

/** Files by path, each with its date in seconds. */
type SaveSet = Record<string, [atSec: number, bytes: Uint8Array]>;

function setup(saves: SaveSet, others: Record<string, Uint8Array | string> = {}) {
  const io = filesIo({ ...STEAM_APPS, ...others });
  const mtimes = new Map<string, number>();
  const put = (path: string, atSec: number, bytes: Uint8Array) => {
    io.files.set(path, bytes);
    mtimes.set(path, atSec * 1000);
  };
  const putAll = (files: SaveSet) => Object.entries(files).forEach(([path, [atSec, bytes]]) => put(path, atSec, bytes));
  putAll(saves);
  const { listDir } = io;
  io.listDir = async (dir) => (await listDir(dir)).map((e) => ({ ...e, mtimeMs: mtimes.get(`${dir}\\${e.name}`) ?? e.mtimeMs }));
  const start = (language: "en" | "fr" = "en") => createEldenRingModule(io, { saveDir: SAVES, backupRoot: BACKUP }, language);
  const game = start();
  /** What each episode tells that was not known before it. */
  async function episodes(id: string, language: "en" | "fr" = "en") {
    const data = await game.loadCharacter(io, id, language);
    const progress = await game.readProgress!(io, id, data.saves.map((s) => s.file), language);
    let known = new Set<string>();
    return buildEpisodes(data).map((episode) => {
      const now = progress.get(episode.saves[episode.saves.length - 1].file)!;
      const added = now.filter((i) => !known.has(i.id));
      known = new Set(now.map((i) => i.id));
      return { ...episode, told: added.map((i) => i.text), ids: added.map((i) => i.id) };
    });
  }
  const copies = () => [...io.files.keys()].filter((p) => p.startsWith(BACKUP) && !p.endsWith(".json")).map((p) => p.slice(BACKUP.length + 1));
  const ids = async () => (await game.listCharacters(io)).map((c) => c.id);
  return { io, game, start, put, putAll, episodes, copies, ids };
}

const live = (extension: string) => `${ACCOUNT}\\ER0000.${extension}`;
const NEW_HERO: SlotFixture = { playtimeSec: HOUR, level: 9, regions: [6100000], deaths: 2, flags: [GRACE], weapons: [DAGGER] };

describe("md5", () => {
  it("agrees with the reference, whatever the length", () => {
    for (const size of [0, 1, 55, 56, 63, 64, 65, 1000]) {
      const data = Uint8Array.from({ length: size }, (_, i) => (i * 7) & 255);
      expect(md5(data)).toBe(createHash("md5").update(data).digest("hex"));
    }
  });
});

describe("tables", () => {
  it("knows where every flag is, and has each once", () => {
    const flags = [...BOSSES, ...GRACES].map(([flag]) => flag);
    expect(flags.filter((f) => !FLAG_BLOCKS.has(Math.floor(f / 1000)))).toEqual([]);
    expect(new Set(flags).size).toBe(flags.length);
  });
});

describe("save", () => {
  it("reads a character", () => {
    const state = readSlotState(
      slotBytes({ playtimeSec: 1, name: "Brynja", classId: 7, level: 42, map: [10, 0, 0], cycle: 2, deaths: 31, regions: [1000000, 6100000], flags: [GODRICK, GRACE], weapons: [DAGGER + 125], held: [0x200003e8], chest: [0x40001fa4, 0x20000400] }),
    );
    expect(state).toMatchObject({ name: "Brynja", classId: 7, level: 42, map: "10_00_00", cycle: 2, deaths: 31, regions: [1000000, 6100000] });
    expect([...state.flags].sort((a, b) => a - b)).toEqual([GRACE, GODRICK].sort((a, b) => a - b));
    expect(state.items.map((i) => i.id)).toEqual([DAGGER + 125, 0x10009c40, 0x200003e8, 0x40001fa4, 0x20000400]);
  });

  it("reads the shorter list of equipment of the first versions", () => {
    expect(readSlotState(slotBytes({ playtimeSec: 1, version: 81, deaths: 5, weapons: [DAGGER] })).deaths).toBe(5);
  });

  const read = (bytes: Uint8Array, known: KnownStates = new Map()) => readSaveFile(filesIo({ "S:\\a": bytes }), "S:\\a", bytes.length, known);

  it("gives the account, the slots and their playtime", async () => {
    const save = await read(saveFile({ 0: NEW_HERO, 7: { ...NEW_HERO, name: "Sigrun", playtimeSec: 77 } }));
    expect(save.account).toBe(4242);
    expect(save.slots.map(({ slot, name, playtimeSec }) => [slot, name, playtimeSec])).toEqual([[0, "Brynja", HOUR], [7, "Sigrun", 77]]);
  });

  it("refuses a file damaged, cut short or of another kind", async () => {
    const whole = saveFile({ 0: NEW_HERO });
    const damaged = whole.slice();
    damaged[FIRST_SLOT_AT + 0x5000] ^= 1;
    const damagedList = whole.slice();
    damagedList[LIST_CHECKSUM_AT + 0x40] ^= 1;
    const other = whole.slice();
    other[0x48] ^= 1;
    for (const bytes of [damaged, damagedList, other, whole.subarray(0, LIST_CHECKSUM_AT + 100), whole.subarray(0, whole.length - 1), whole.subarray(0, 100), new Uint8Array(0)]) {
      await expect(read(bytes)).rejects.toThrow(/Elden Ring save/);
    }
  });

  it("refuses a damaged character even when the same one was read in another file", async () => {
    const known: KnownStates = new Map();
    const whole = saveFile({ 0: NEW_HERO });
    await read(whole, known);
    const damaged = whole.slice();
    damaged[FIRST_SLOT_AT + 0x5000] ^= 1;
    await expect(read(damaged, known)).rejects.toThrow(/damaged/);
  });

  it("refuses a file the game replaces meanwhile", async () => {
    const io = filesIo({ "S:\\a": saveFile({ 0: NEW_HERO }) });
    const { readBytes } = io;
    let reads = 0;
    io.readBytes = (path, size, at) => {
      if (++reads === 4) io.files.set("S:\\a", saveFile({ 0: NEW_HERO, 1: NEW_HERO }));
      return readBytes(path, size, at);
    };
    await expect(readSaveFile(io, "S:\\a", io.files.get("S:\\a")!.length, new Map())).rejects.toThrow(/changed/);
  });

  it("only leaves out a character it does not understand", async () => {
    const save = await read(saveFile({ 0: NEW_HERO, 1: { ...NEW_HERO, flags: [6000] } }));
    expect(save.slots.map((s) => [s.state !== undefined, s.error !== undefined])).toEqual([[true, false], [false, true]]);
  });
});

describe("parties", () => {
  it("has one per character and kind of save, and says which mod", async () => {
    const { game, io } = setup({
      [live("sl2")]: [T0, saveFile({ 0: NEW_HERO })],
      [live("co2")]: [T0, saveFile({ 0: { ...NEW_HERO, name: "Sigrun" } })],
      [live("err")]: [T0, saveFile({ 0: { ...NEW_HERO, name: "Astrid", cycle: 2 } })],
      [`${ACCOUNT}\\ER0000.backup1`]: [T0, saveFile({ 0: { ...NEW_HERO, name: "Nobody" } })],
    });
    const parties = await game.listCharacters(io);
    expect(parties.map((p) => p.name)).toEqual(["Brynja", "Sigrun — Seamless Co-op", "Astrid — Reforged — New Game+ 2"]);
    expect(parties[0]).toMatchObject({ level: 9, location: "Limgrave", lastPlayedMs: T0 * 1000, saveCount: 1 });
    // The name of the character is not in the file names made from it.
    expect(parties[0].id).toMatch(/^sl2-[0-9a-f]{8}$/);
  });

  it("leaves a character out of a mod until it is played there, then tells it whole", async () => {
    const hero = { ...NEW_HERO, flags: [MARGIT] };
    const { ids, put, episodes } = setup({ [live("sl2")]: [T0, saveFile({ 0: hero })], [live("err")]: [T0 + DAY, saveFile({ 0: hero })] });
    expect(await ids()).toHaveLength(1);
    put(live("err"), T0 + 2 * DAY, saveFile({ 0: { ...hero, playtimeSec: 2 * HOUR, flags: [MARGIT, GODRICK] } }));
    const [own, mod] = await ids();
    expect(mod.replace("err", "sl2")).toBe(own);
    expect((await episodes(own)).map((e) => e.ids.filter((i) => i.startsWith("boss")))).toEqual([[`boss-${MARGIT}`]]);
    expect((await episodes(mod)).map((e) => e.ids.filter((i) => i.startsWith("boss")))).toEqual([[`boss-${GODRICK}`, `boss-${MARGIT}`]]);
  });

  it("tells another character of the same name in the same slot apart", async () => {
    const old = { ...NEW_HERO, playtimeSec: 50 * HOUR, regions: LONG_REGIONS };
    const { ids, putAll, game, io } = setup({ [live("sl2")]: [T0, saveFile({ 0: old })] });
    await game.backup(io, "");
    putAll({ [live("sl2")]: [T0 + DAY, saveFile({ 0: NEW_HERO })] });
    const [first, second] = await ids();
    expect(second).toBe(`${first}-2`);
  });

  it("follows a character to another slot, and to another account", async () => {
    const hero = { ...NEW_HERO, regions: LONG_REGIONS };
    const { ids, putAll, game, io } = setup({ [live("sl2")]: [T0, saveFile({ 1: hero })] });
    await game.backup(io, "");
    putAll({ [live("sl2")]: [T0 + DAY, saveFile({ 0: { ...hero, playtimeSec: 9 * HOUR, regions: [...LONG_REGIONS, 6200000] } }, 5151)] });
    expect(await ids()).toHaveLength(1);
  });
});

describe("mods", () => {
  const hero = { ...NEW_HERO, regions: LONG_REGIONS };
  const played = { ...hero, playtimeSec: 3 * HOUR, flags: [GRACE, MARGIT] };

  it("keeps telling a character played in a mod once that save is brought back to the game", async () => {
    const all = setup({ [live("sl2")]: [T0, saveFile({ 0: hero })], [live("co2")]: [T0, saveFile({ 0: hero })] });
    await all.game.backup(all.io, "");
    expect(await all.ids()).toHaveLength(1);
    all.put(live("co2"), T0 + DAY, saveFile({ 0: played }));
    await all.game.backup(all.io, "");
    const [, coop] = await all.ids();
    const told = await all.episodes(coop);
    // Windows gives the copy of a file its date; an older one may be found too.
    for (const atSec of [T0 + 2 * DAY, T0 + DAY, T0 + HOUR]) {
      all.put(live("sl2"), atSec, saveFile({ 0: played }));
      await all.game.backup(all.io, "");
      expect(await all.ids()).toContain(coop);
      expect((await all.episodes(coop)).map((e) => [e.id, e.ids])).toEqual(told.map((e) => [e.id, e.ids]));
    }
  });

  it("tells what was played there before the game's save took it, even when both are found at once", async () => {
    const all = setup({
      [live("sl2")]: [T0 + 2 * DAY, saveFile({ 0: { ...played, playtimeSec: 5 * HOUR } })],
      [live("co2.bak")]: [T0 + DAY, saveFile({ 0: played })],
      [live("co2")]: [T0 + 2 * DAY, saveFile({ 0: { ...played, playtimeSec: 5 * HOUR } })],
    });
    const [, coop] = await all.ids();
    expect(await all.episodes(coop)).toHaveLength(2);
  });

  it("does not take a character for one of the mod when the game's save has moved on", async () => {
    const all = setup({ [live("sl2")]: [T0, saveFile({ 0: hero })], [live("co2")]: [T0, saveFile({ 0: hero })] });
    const [own] = await all.ids();
    // The copies are out of reach.
    all.put(live("sl2"), T0 + DAY, saveFile({ 0: played }));
    expect(await all.ids()).toEqual([own]);
  });

  it("settles nothing while the game's save that may have the character cannot be read", async () => {
    const all = setup({ [live("sl2")]: [T0, new Uint8Array(10)], [live("co2")]: [T0, saveFile({ 0: hero })] });
    const [coop] = await all.ids();
    await expect(all.game.loadCharacter(all.io, coop)).rejects.toMatchObject({ info: { code: "unreadableFile" } });
    all.put(live("sl2"), T0 + 1, saveFile({ 0: hero }));
    expect(await all.ids()).toEqual([coop.replace("co2", "sl2")]);
  });
});

describe("ids", () => {
  const IDS = "A:\\elden-ring\\ids.json";
  const other = (count: number) => Array.from({ length: count }, (_, i) => 6200000 + i);
  const first = { ...NEW_HERO, regions: LONG_REGIONS, level: 11 };
  const second = { ...NEW_HERO, regions: other(25), level: 22, playtimeSec: 2 * HOUR };
  /** A copy of another PC, put back among the others. */
  const copy = (atSec: number) => `${BACKUP}\\sl2\\${atSec}-0123456789abcdef.sl2`;
  const levels = async ({ game, io }: ReturnType<typeof setup>) => Object.fromEntries((await game.listCharacters(io)).map((c) => [c.id, c.level]));

  async function namesakes() {
    const all = setup({ [live("sl2")]: [T0, saveFile({ 0: first, 1: second })] });
    const [a, b] = await all.ids();
    expect(b).toBe(`${a}-2`);
    expect(await levels(all)).toEqual({ [a]: 11, [b]: 22 });
    return { all, a, b };
  }

  it("stay when an older save of the second character of a name is found", async () => {
    const { all, a, b } = await namesakes();
    all.put(copy(T0 - 9 * DAY), T0, saveFile({ 1: { ...second, playtimeSec: HOUR, regions: other(21) } }));
    expect(await levels(all)).toEqual({ [a]: 11, [b]: 22 });
    // Those of a New Game+ follow.
    all.put(live("sl2"), T0 + DAY, saveFile({ 0: first, 1: { ...second, playtimeSec: 9 * HOUR, cycle: 1, level: 33 } }));
    all.put(copy(T0), T0, saveFile({ 0: first, 1: second }));
    expect(await levels(all)).toEqual({ [a]: 11, [b]: 22, [`${b}-ng1`]: 33 });
  });

  it("stay when the copies are out of reach and the first one is gone from the game", async () => {
    const { all, a, b } = await namesakes();
    // Played since: no file holds a state already seen.
    all.put(live("sl2"), T0 + DAY, saveFile({ 1: { ...second, playtimeSec: 3 * HOUR, level: 23 } }));
    expect(await levels(all)).toEqual({ [b]: 23 });
    all.put(live("sl2"), T0 + 2 * DAY, saveFile({ 1: { ...second, playtimeSec: 3 * HOUR, level: 23 }, 2: { ...NEW_HERO, level: 1 } }));
    expect(await levels(all)).toEqual({ [b]: 23, [`${a}-3`]: 1 });
  });

  it("stay when a character was moved to another slot before being played there", async () => {
    const young = { ...NEW_HERO, regions: LONG_REGIONS.slice(0, 5) };
    const all = setup({ [live("sl2")]: [T0, saveFile({ 0: young })] });
    const [id] = await all.ids();
    all.put(live("sl2"), T0 + DAY, saveFile({ 3: young }));
    expect(await all.ids()).toEqual([id]);
    // The record is not written again for nothing.
    const { writeText } = all.io;
    let written = 0;
    all.io.writeText = async (...args) => {
      written++;
      return writeText(...args);
    };
    expect(await all.ids()).toEqual([id]);
    expect(written).toBe(0);
    all.put(live("sl2"), T0 + 2 * DAY, saveFile({ 3: { ...young, playtimeSec: 9 * HOUR, regions: LONG_REGIONS.slice(0, 8) } }));
    expect(await all.ids()).toEqual([id]);
  });

  it("stay when an earlier save was brought back, then played, by a character little played", async () => {
    const at = (hours: number) => saveFile({ 0: { ...NEW_HERO, playtimeSec: hours * HOUR, regions: LONG_REGIONS.slice(0, hours) } });
    const all = setup({ [live("sl2")]: [T0, at(1)] });
    const { io, game, put, ids } = all;
    const [id] = await ids();
    await game.backup(io, "");
    put(live("sl2"), T0 + DAY, at(5));
    await game.backup(io, "");
    put(live("sl2"), T0 + 2 * DAY, at(1));
    expect(await ids()).toEqual([id]);
    // Seen again before it is played: nothing is forgotten.
    expect(await ids()).toEqual([id]);
    put(live("sl2"), T0 + 3 * DAY, at(2));
    expect(await ids()).toEqual([id]);
    await game.backup(io, "");
    expect((await all.episodes(id)).map((e) => e.playtimeEndSec)).toEqual([HOUR, 2 * HOUR]);
    put(live("sl2"), T0 + 4 * DAY, at(3));
    expect(await ids()).toEqual([id]);
    // Another one begun in its place is not taken for it.
    put(live("sl2"), T0 + 5 * DAY, saveFile({ 0: { ...NEW_HERO, playtimeSec: HOUR / 2 } }));
    expect((await ids()).sort()).toEqual([id, `${id}-2`]);
  });

  it("stay when a character brought back to an earlier save is moved to another slot, then played", async () => {
    const at = (hours: number, slot: number) => saveFile({ [slot]: { ...NEW_HERO, playtimeSec: hours * HOUR, regions: LONG_REGIONS.slice(0, hours) } });
    const { io, game, put, ids, episodes } = setup({ [live("sl2")]: [T0, at(1, 0)] });
    const [id] = await ids();
    await game.backup(io, "");
    put(live("sl2"), T0 + DAY, at(5, 0));
    await game.backup(io, "");
    put(live("sl2"), T0 + 2 * DAY, at(1, 0));
    expect(await ids()).toEqual([id]);
    expect((await episodes(id)).map((e) => e.playtimeEndSec)).toEqual([HOUR]);
    put(live("sl2"), T0 + 3 * DAY, at(1, 3));
    expect(await ids()).toEqual([id]);
    // What was given up does not come back.
    expect((await episodes(id)).map((e) => e.playtimeEndSec)).toEqual([HOUR]);
    put(live("sl2"), T0 + 4 * DAY, at(2, 3));
    expect(await ids()).toEqual([id]);
    expect((await episodes(id)).map((e) => e.playtimeEndSec)).toEqual([HOUR, 2 * HOUR]);
  });

  it("stay when a character is brought back from a state no copy was made of, then played", async () => {
    const at = (hours: number) => saveFile({ 0: { ...NEW_HERO, playtimeSec: hours * HOUR, regions: LONG_REGIONS.slice(0, hours) } });
    const { io, game, put, ids } = setup({ [live("sl2")]: [T0, at(1)] });
    const [id] = await ids();
    await game.backup(io, "");
    put(live("sl2"), T0 + DAY, at(5));
    expect(await ids()).toEqual([id]);
    put(live("sl2"), T0 + 2 * DAY, at(1));
    expect(await ids()).toEqual([id]);
    put(live("sl2"), T0 + 3 * DAY, at(2));
    expect(await ids()).toEqual([id]);
  });

  it("stay when a save shows that two characters are one", async () => {
    // In two slots, too little played to tell.
    const young = { ...NEW_HERO, regions: LONG_REGIONS.slice(0, 5) };
    const all = setup({ [live("sl2")]: [T0, saveFile({ 0: young })], [live("sl2.bak")]: [T0 - DAY, saveFile({ 3: { ...first, playtimeSec: 9 * HOUR } })] });
    const before = await levels(all);
    expect(Object.values(before)).toEqual([11, 9]);
    all.put(copy(T0 - DAY / 2), T0, saveFile({ 0: { ...first, playtimeSec: HOUR / 2, regions: LONG_REGIONS.slice(0, 22) } }));
    expect(Object.keys(await levels(all))).toEqual(Object.keys(before));
    // What comes next is of the one seen last.
    all.put(live("sl2"), T0 + DAY, saveFile({ 0: { ...first, playtimeSec: 12 * HOUR, level: 40 } }));
    expect(await levels(all)).toEqual({ [Object.keys(before)[0]]: 11, [Object.keys(before)[1]]: 40 });
  });

  it("stay when a save shows that one character is two", async () => {
    const all = setup({ [live("sl2.bak")]: [T0, saveFile({ 0: NEW_HERO })], [live("sl2")]: [T0 + 2 * DAY, saveFile({ 0: { ...NEW_HERO, playtimeSec: 2 * HOUR, level: 12 } })] });
    const [id] = await all.ids();
    all.put(copy(T0 + DAY), T0, saveFile({ 0: { ...NEW_HERO, playtimeSec: 30 * HOUR, regions: LONG_REGIONS } }));
    expect(await all.ids()).toEqual([id]);
  });

  it("are the same when two readings run together, by two copies of the module", async () => {
    const all = setup({ [live("sl2")]: [T0, saveFile({ 0: first, 1: second })] });
    const lists = await Promise.all([all.game, all.start(), all.start()].map((game) => game.listCharacters(all.io)));
    for (const list of lists) expect(list).toEqual(lists[0]);
    expect(await all.ids()).toEqual(lists[0].map((c) => c.id));
  });

  it("are given again by date when the record is gone, and to nobody when it cannot be read", async () => {
    const { all, a, b } = await namesakes();
    const record = new TextDecoder().decode(all.io.files.get(IDS));
    for (const broken of ["{", "[]", "{}", record.replace(a, "brynja"), record.replace('"places":[', '"places":[3,')]) {
      await all.io.writeText(IDS, broken);
      const fails = { info: { code: "unreadableFile", path: IDS } };
      await expect(all.game.listCharacters(all.io)).rejects.toMatchObject(fails);
      await expect(all.game.loadCharacter(all.io, a)).rejects.toMatchObject(fails);
      await expect(all.game.backup(all.io, "")).rejects.toMatchObject(fails);
      expect(new TextDecoder().decode(all.io.files.get(IDS))).toBe(broken);
    }
    all.io.files.delete(IDS);
    expect(await levels(all)).toEqual({ [a]: 11, [b]: 22 });
  });
});

describe("backup", () => {
  it("copies a save once, and again only when a character was played", async () => {
    const bytes = saveFile({ 0: NEW_HERO });
    const { game, io, copies, put } = setup({ [live("sl2")]: [T0, bytes], [live("sl2.bak")]: [T0 - 60, bytes] });
    expect(await game.backup(io, "")).toMatchObject({ copied: 1, skipped: 1 });
    // The game was opened, and nobody played.
    put(live("sl2"), T0 + DAY, bytes);
    expect(await game.backup(io, "")).toMatchObject({ copied: 0, skipped: 2 });
    put(live("sl2"), T0 + 2 * DAY, saveFile({ 0: { ...NEW_HERO, playtimeSec: 2 * HOUR } }));
    expect(await game.backup(io, "")).toMatchObject({ copied: 1 });
    expect(copies().map((c) => c.replace(/-[0-9a-f]{16}/, ""))).toEqual([`sl2\\${T0 - 60}.sl2`, `sl2\\${T0 + 2 * DAY}.sl2`]);
    expect(await game.backupFolders(io)).toEqual([`${BACKUP}\\sl2`, `${BACKUP}\\steam`]);
  });

  it("copies the mods' saves, and the copies Reforged makes of its own", async () => {
    const at = (hours: number) => saveFile({ 0: { ...NEW_HERO, playtimeSec: hours * HOUR } });
    const { game, io, copies } = setup({
      [live("co2")]: [T0, at(1)],
      [live("err")]: [T0 + DAY, at(3)],
      [`${ACCOUNT}\\ERR Backups\\20-02-03--04-05-06--ER0000.err`]: [T0, at(2)],
    });
    expect(await game.backup(io, "")).toMatchObject({ copied: 3 });
    expect(copies().map((c) => c.split("\\")[0]).sort()).toEqual(["co2", "err", "err"]);
  });

  it("copies a save told while the game is still running: the next one replaces it", async () => {
    const now = Math.floor(Date.now() / 1000);
    const { game, io, put, episodes, ids } = setup({ [live("sl2")]: [now, saveFile({ 0: NEW_HERO })] });
    await game.backup(io, "");
    const [id] = await ids();
    const [told] = await episodes(id);
    put(live("sl2"), now + 60, saveFile({ 0: { ...NEW_HERO, playtimeSec: HOUR + 60 } }));
    await game.backup(io, "");
    expect((await episodes(id)).map((e) => e.id)).toEqual([told.id]);
  });

  it("copies neither a damaged save nor one without characters", async () => {
    const damaged = saveFile({ 0: NEW_HERO });
    damaged[FIRST_SLOT_AT + 0x5000] ^= 1;
    const { game, io } = setup({
      [live("sl2")]: [T0, damaged],
      [live("err")]: [T0, saveFile({})],
    });
    expect(await game.backup(io, "")).toMatchObject({ copied: 0 });
  });

  it("makes a damaged copy again", async () => {
    const { game, io, copies, start } = setup({ [live("sl2")]: [T0, saveFile({ 0: NEW_HERO })] });
    await game.backup(io, "");
    const path = `${BACKUP}\\${copies()[0]}`;
    io.files.set(path, io.files.get(path)!.subarray(0, 5000));
    expect(await start().backup(io, "")).toMatchObject({ copied: 1 });
    expect(io.files.get(path)!.length).toBeGreaterThan(5000);
  });

  it("makes again a copy damaged in a character, or cut short in the part that is not read", async () => {
    for (const damage of [(b: Uint8Array) => b.map((v, i) => (i === FIRST_SLOT_AT + 0x5000 ? v ^ 1 : v)), (b: Uint8Array) => b.slice(0, b.length - 1)]) {
      const { game, io, copies, put } = setup({ [live("sl2")]: [T0, saveFile({ 0: NEW_HERO })] });
      await game.backup(io, "");
      const path = `${BACKUP}\\${copies()[0]}`;
      const whole = io.files.get(path)!;
      put(path, T0 + 1, damage(whole));
      expect(await game.backup(io, "")).toMatchObject({ copied: 1 });
      expect(Buffer.compare(io.files.get(path)!, whole)).toBe(0);
    }
  });

  it("fails while a save not copied yet, and already told, cannot be read", async () => {
    const all = setup({ [live("sl2")]: [T0, saveFile({ 0: NEW_HERO })] });
    await all.game.backup(all.io, "");
    const [id] = await all.ids();
    all.put(live("sl2"), T0 + DAY, saveFile({ 0: { ...NEW_HERO, playtimeSec: 2 * HOUR } }));
    expect(await all.episodes(id)).toHaveLength(2);
    all.put(live("sl2"), T0 + DAY + 1, new Uint8Array(10));
    await expect(all.game.loadCharacter(all.io, id)).rejects.toMatchObject({ info: { code: "unreadableFile", path: live("sl2") } });
    // The other kinds of saves do not wait for a mod's.
    all.put(live("sl2"), T0 + DAY, saveFile({ 0: { ...NEW_HERO, playtimeSec: 2 * HOUR } }));
    all.put(live("err"), T0 + DAY, new Uint8Array(10));
    expect(await all.episodes(id)).toHaveLength(2);
  });

  it("does not wait for a damaged file older than the copies of its account", async () => {
    const damaged = new Uint8Array(10);
    const all = setup({ [live("sl2")]: [T0, saveFile({ 0: NEW_HERO })], [live("sl2.bak")]: [T0 - DAY, damaged] });
    await all.game.backup(all.io, "");
    const [id] = await all.ids();
    expect(await all.episodes(id)).toHaveLength(1);
    // Those of another account say nothing of it.
    const path = `${OTHER_ACCOUNT}\\ER0000.sl2`;
    all.put(path, T0 - DAY, damaged);
    await expect(all.game.loadCharacter(all.io, id)).rejects.toMatchObject({ info: { code: "unreadableFile", path } });
  });

  it("waits for a file that cannot be opened, unless it has its own copy", async () => {
    const locked = live("sl2.bak");
    const earlier = saveFile({ 0: NEW_HERO });
    const later = saveFile({ 0: { ...NEW_HERO, playtimeSec: 9 * HOUR } });
    const lock = (io: ReturnType<typeof setup>["io"]) => {
      const { readBytes } = io;
      io.readBytes = async (p, ...rest) => {
        if (p === locked) throw new Error("in use");
        return readBytes(p, ...rest);
      };
    };
    const saves: SaveSet = { [live("sl2")]: [T0 + DAY, later], [locked]: [T0, earlier] };

    const copied = setup(saves);
    await copied.game.backup(copied.io, "");
    lock(copied.io);
    const [id] = await copied.ids();
    await expect(copied.start().loadCharacter(copied.io, id)).resolves.toMatchObject({ saves: { length: 2 } });

    // The newer save was copied, not this one.
    const uncopied = setup(saves);
    lock(uncopied.io);
    await uncopied.game.backup(uncopied.io, "");
    await expect(uncopied.game.loadCharacter(uncopied.io, id)).rejects.toMatchObject({ info: { code: "unreadableFile", path: locked } });
  });

  it("copies a character it does not understand, and says that it cannot be read", async () => {
    const { game, io, ids } = setup({ [live("sl2")]: [T0, saveFile({ 0: NEW_HERO, 1: { ...NEW_HERO, name: "Sigrun", flags: [6000] } })] });
    expect(await game.backup(io, "")).toMatchObject({ copied: 1 });
    // The others do not wait for it.
    const [id] = await ids();
    await expect(game.loadCharacter(io, id)).resolves.toBeDefined();
  });

  it("fails on a character while a copy that may hold it cannot be read, whatever the reason", async () => {
    const { game, io, copies, start, ids } = setup({ [live("sl2")]: [T0, saveFile({ 0: NEW_HERO })], [live("co2")]: [T0, saveFile({ 0: { ...NEW_HERO, playtimeSec: 9 * HOUR } })] });
    await game.backup(io, "");
    const [own, coop] = await ids();
    const path = `${BACKUP}\\${copies().find((c) => c.startsWith("co2"))}`;
    const { readBytes } = io;
    io.readBytes = async (p, ...rest) => {
      if (p === path) throw new Error("in use");
      return readBytes(p, ...rest);
    };
    io.files.delete(CACHE);
    const later = start();
    await expect(later.loadCharacter(io, coop)).rejects.toMatchObject({ info: { code: "unreadableFile", path } });
    await expect(later.readProgress!(io, coop, [], "en")).rejects.toMatchObject({ info: { code: "unreadableFile", path } });
    await expect(later.loadCharacter(io, own)).resolves.toBeDefined();
  });
});

describe("what was read of the files, kept on disk", () => {
  const OTHER: SlotFixture = { ...NEW_HERO, name: "Ulf", playtimeSec: 2 * HOUR, flags: [GRACE, MARGIT] };
  const PLAYED: SlotFixture = { ...NEW_HERO, playtimeSec: 3 * HOUR, flags: [GRACE, GODRICK] };
  async function played() {
    const all = setup({ [live("sl2")]: [T0, saveFile({ 0: NEW_HERO, 1: OTHER })] });
    await all.game.backup(all.io, "");
    all.put(live("sl2"), T0 + DAY, saveFile({ 0: PLAYED, 1: OTHER }));
    await all.game.backup(all.io, "");
    const read = new Set<string>();
    const { readBytes } = all.io;
    // A checksum alone only tells that the file is still the same.
    all.io.readBytes = async (path, maxBytes, offset) => {
      if (maxBytes !== 16) read.add(path);
      return readBytes(path, maxBytes, offset);
    };
    const filesRead = () => [...read].filter((path) => /ER0000|backup.*sl2$/.test(path));
    /** What the app shows once started again, and the saves it read for that. */
    const restarted = async () => {
      const game = all.start();
      read.clear();
      const characters = await game.listCharacters(all.io);
      const told = await Promise.all(
        characters.map(async ({ id }) => {
          const data = await game.loadCharacter(all.io, id);
          return [data, await game.readProgress!(all.io, id, data.saves.map((s) => s.file), "en")];
        }),
      );
      return { shown: { characters, told }, read: filesRead() };
    };
    return { ...all, read, filesRead, restarted };
  }

  it("gives the same after a restart, without reading them again", async () => {
    const { io, restarted } = await played();
    io.files.delete(CACHE);
    const first = await restarted();
    expect(first.read).toHaveLength(3);
    expect(await restarted()).toEqual({ ...first, read: [] });
  });

  it("reads a file again once it was written since", async () => {
    const { put, restarted } = await played();
    await restarted();
    put(live("sl2"), T0 + 2 * DAY, saveFile({ 0: { ...PLAYED, playtimeSec: 5 * HOUR, level: 30 }, 1: OTHER }));
    const { shown, read } = await restarted();
    expect(read).toEqual([live("sl2")]);
    expect(shown.characters.map((c) => c.level)).toContain(30);
  });

  it("is made again when damaged, of another version or read with other tables", async () => {
    const { io, restarted } = await played();
    const { shown } = await restarted();
    const whole = (await io.readText(CACHE))!;
    for (const damaged of [whole.slice(0, -1), whole.replace(/"version":"1-[0-9a-f]+"/, '"version":"1-0"'), whole.replace('"version":"1-', '"version":"0-'), whole.replace('"content":', '"content":{},"former":')]) {
      expect(damaged).not.toBe(whole);
      await io.writeText(CACHE, damaged);
      expect(await restarted()).toMatchObject({ shown, read: { length: 3 } });
      expect(await io.readText(CACHE)).toBe(whole);
    }
  });

  it("does not hide a copy damaged without a new date: it is made again", async () => {
    const { io, restarted, start } = await played();
    const { shown } = await restarted();
    const copy = [...io.files.keys()].filter((path) => /backup.*sl2$/.test(path)).sort().pop()!;
    const whole = io.files.get(copy)!;
    io.files.set(copy, new Uint8Array(whole.length));
    expect(await start().backup(io, "")).toMatchObject({ copied: 1 });
    expect(Buffer.compare(io.files.get(copy)!, whole)).toBe(0);
    expect(await restarted()).toMatchObject({ shown });
  });

  it("leaves out a file with a character it does not understand, to read it again with the next version", async () => {
    const { io, put, start, read, filesRead } = await played();
    put(live("sl2"), T0 + 2 * DAY, saveFile({ 0: PLAYED, 1: { ...OTHER, flags: [6000] } }));
    for (let time = 0; time < 2; time++) {
      read.clear();
      await start().listCharacters(io);
      expect(filesRead()).toEqual([live("sl2")]);
    }
  });
});

describe("timeline", () => {
  /** Each state is copied, then replaced in the game's folder. */
  async function played(states: [atSec: number, slot: SlotFixture][], others: Record<string, Uint8Array | string> = {}) {
    const all = setup({}, others);
    for (const [atSec, slot] of states) {
      all.put(live("sl2"), atSec, saveFile({ 0: slot }));
      await all.game.backup(all.io, "");
    }
    return all;
  }

  it("tells what each session adds", async () => {
    const { ids, episodes } = await played([
      [T0, NEW_HERO],
      [T0 + DAY, { ...NEW_HERO, playtimeSec: 3 * HOUR, level: 20, regions: [6100000, 1000000, 6100001, 6102000], deaths: 9, flags: [GRACE, MARGIT, GODRICK], weapons: [DAGGER + 100, BLACK_KNIFE + 3], held: [0x200003e8], map: [10, 0, 0] }],
    ]);
    const [id] = await ids();
    const [first, second] = await episodes(id);
    expect(first).toMatchObject({ playtimeStartSec: 0, playtimeEndSec: HOUR, levelEnd: 9, locations: ["Limgrave"] });
    expect(first.told).toEqual(["Deaths of the character since the beginning: 2 in all", "Entered Limgrave (area 1 of the journey)", "Grace: Godrick the Grafted, in Stormveil Castle", "Weapon: Dagger"]);
    expect(second).toMatchObject({ startRealMs: (T0 + DAY - 2 * HOUR) * 1000, levelStart: 9, levelEnd: 20, locations: ["Stormveil Castle"] });
    expect(second.told).toEqual([
      "Deaths of the character since the beginning: 9 in all",
      "Defeated Godrick the Grafted, in Stormveil Castle",
      "Defeated Margit, the Fell Omen, in Stormveil Castle",
      "Entered Stormveil Castle (area 2 of the journey)",
      "Entered Weeping Peninsula (area 3 of the journey)",
      "Weapon: Black Knife",
      "Talisman: Crimson Amber Medallion",
    ]);
  });

  it("tells apart the underground areas that share a map, without giving away the one that opens later", async () => {
    const wells = [1207031, 1202032, 1202033, 1202034, 1202001, 1202011, 1202012, 1202013, 1201001, 1201000];
    const city = [1207021, 1202000];
    const { ids, episodes } = await played([
      // Nobody knows where 1202005 is.
      [T0, { ...NEW_HERO, regions: [...wells, 1202005], map: [12, 2, 0] }],
      [T0 + DAY, { ...NEW_HERO, playtimeSec: 3 * HOUR, regions: [...wells, 1202005, ...city], map: [12, 9, 0] }],
      [T0 + 2 * DAY, { ...NEW_HERO, playtimeSec: 5 * HOUR, regions: [...wells, 1202005, ...city, 1201011, 1201015], map: [12, 1, 0] }],
      [T0 + 3 * DAY, { ...NEW_HERO, playtimeSec: 7 * HOUR, regions: [...wells, 1202005, ...city, 1201011, 1201015, 1204000], map: [12, 7, 0] }],
    ]);
    const [id] = await ids();
    const found = await episodes(id);
    expect(found.map(({ told }) => told.filter((text) => text.startsWith("Entered")))).toEqual([
      ["Entered Siofra River (area 1 of the journey)", "Entered Ainsel River (area 2 of the journey)"],
      ["Entered Nokron, Eternal City (area 3 of the journey)"],
      ["Entered Lake of Rot (area 4 of the journey)"],
      [],
    ]);
    // The other maps of these saves cover two areas.
    expect(found.map((e) => e.locations)).toEqual([[], ["Nokron, Eternal City"], [], []]);
  });

  it("tells the regions next to a castle or a hidden area as the area they are in", async () => {
    const giants = [6501000, 6502000, 6502010];
    const { ids, episodes } = await played([
      [T0, { ...NEW_HERO, regions: [1400011, 1100011] }],
      [T0 + DAY, { ...NEW_HERO, playtimeSec: 3 * HOUR, regions: [1400011, 1100011, 1400010, 1100010, ...giants] }],
      [T0 + 2 * DAY, { ...NEW_HERO, playtimeSec: 5 * HOUR, regions: [1400011, 1100011, 1400010, 1100010, ...giants, 6503000] }],
    ]);
    const [id] = await ids();
    expect((await episodes(id)).map(({ told }) => told.filter((text) => text.startsWith("Entered")))).toEqual([
      ["Entered Liurnia of the Lakes (area 1 of the journey)", "Entered Capital Outskirts (area 2 of the journey)"],
      [
        "Entered Academy of Raya Lucaria (area 3 of the journey)",
        "Entered Leyndell, Royal Capital (area 4 of the journey)",
        "Entered Mountaintops of the Giants (area 5 of the journey)",
      ],
      ["Entered Consecrated Snowfield (area 6 of the journey)"],
    ]);
  });

  it.each([
    ["Carian Study Hall", 3411000, "Divine Tower of Liurnia", 3411090],
    ["Sealed Tunnel", 3412011, "Divine Tower of West Altus", 3412090],
  ])("does not tell the tower behind %s before it is reached", async (place, region, tower, towerRegion) => {
    const { ids, episodes } = await played([
      [T0, { ...NEW_HERO, regions: [region] }],
      [T0 + DAY, { ...NEW_HERO, playtimeSec: 3 * HOUR, regions: [region, towerRegion] }],
    ]);
    const [id] = await ids();
    expect((await episodes(id)).map(({ told }) => told.filter((text) => text.startsWith("Entered")))).toEqual([
      [`Entered ${place} (area 1 of the journey)`],
      [`Entered ${tower} (area 2 of the journey)`],
    ]);
  });

  it.each([6860001, 6860002, 6860004])("does so in the Land of Shadow too, for the region %i", async (manse) => {
    const regions = [2101000, 2101013, 6860000];
    const { ids, episodes } = await played([
      [T0, { ...NEW_HERO, regions }],
      [T0 + DAY, { ...NEW_HERO, playtimeSec: 3 * HOUR, regions: [...regions, manse] }],
    ]);
    const [id] = await ids();
    expect((await episodes(id)).map(({ told }) => told.filter((text) => text.startsWith("Entered")))).toEqual([
      [
        "Entered Specimen Storehouse (area 1 of the journey)",
        "Entered Scaduview (area 2 of the journey)",
        "Entered Abyssal Woods (area 3 of the journey)",
      ],
      ["Entered Midra's Manse (area 4 of the journey)"],
    ]);
  });

  it("names in the writing language what has an official name, with the same ids", async () => {
    const { ids, episodes } = await played([[T0, { ...NEW_HERO, flags: [MARGIT] }]]);
    const [id] = await ids();
    const [english] = await episodes(id);
    const [french] = await episodes(id, "fr");
    expect(french.told).toContain("Defeated Margit le Déchu, in Château de Voilorage");
    expect(french.ids).toEqual(english.ids);
  });

  it("keeps saves far apart in one session when they were spent playing", async () => {
    const { ids, episodes } = await played([[T0, NEW_HERO], [T0 + 2 * HOUR, { ...NEW_HERO, playtimeSec: 3 * HOUR - 60 }], [T0 + DAY, { ...NEW_HERO, playtimeSec: 4 * HOUR }]]);
    const [id] = await ids();
    expect((await episodes(id)).map((e) => e.saves.length)).toEqual([2, 1]);
  });

  it("does not tell an item again once sold and found again", async () => {
    const { ids, episodes } = await played([
      [T0, NEW_HERO],
      [T0 + DAY, { ...NEW_HERO, playtimeSec: 2 * HOUR, weapons: [] }],
      [T0 + 2 * DAY, { ...NEW_HERO, playtimeSec: 3 * HOUR }],
    ]);
    const [id] = await ids();
    expect((await episodes(id)).map((e) => e.told.includes("Weapon: Dagger"))).toEqual([true, false, false]);
  });

  it("drops the way given up when an earlier save is brought back", async () => {
    const hero = { ...NEW_HERO, regions: LONG_REGIONS };
    const { ids, episodes } = await played([
      [T0, hero],
      [T0 + DAY, { ...hero, playtimeSec: 5 * HOUR, flags: [GODRICK] }],
      [T0 + 2 * DAY, { ...hero, playtimeSec: 2 * HOUR, flags: [MARGIT] }],
    ]);
    const [id, ...others] = await ids();
    expect(others).toEqual([]);
    expect((await episodes(id)).map((e) => e.ids.filter((i) => i.startsWith("boss")))).toEqual([[], [`boss-${MARGIT}`]]);
  });

  describe("a save brought back and not played since", () => {
    const early = { ...NEW_HERO, regions: LONG_REGIONS };
    const late = { ...early, playtimeSec: 5 * HOUR, level: 30, flags: [GRACE, GODRICK] };

    it("ends there, with the episodes before it as they were", async () => {
      const all = await played([[T0, early], [T0 + DAY, late]]);
      const [id] = await all.ids();
      const [first] = await all.episodes(id);
      // Its date is the one it had, or the one it was brought back on.
      for (const atSec of [T0, T0 + 2 * DAY]) {
        all.put(live("sl2"), atSec, saveFile({ 0: early }));
        await all.game.backup(all.io, "");
        expect((await all.game.listCharacters(all.io)).map((c) => [c.id, c.level])).toEqual([[id, 9]]);
        expect(await all.episodes(id)).toEqual([first]);
      }
      all.put(live("sl2"), T0 + 3 * DAY, saveFile({ 0: { ...early, playtimeSec: 2 * HOUR, flags: [GRACE, MARGIT] } }));
      expect((await all.episodes(id)).map((e) => e.ids.filter((i) => i.startsWith("boss")))).toEqual([[], [`boss-${MARGIT}`]]);
    });

    it("fails while the file it may be in cannot be read", async () => {
      const all = await played([[T0, early], [T0 + DAY, late]]);
      const [id] = await all.ids();
      all.put(live("sl2"), T0, new Uint8Array(10));
      await expect(all.game.loadCharacter(all.io, id)).rejects.toMatchObject({ info: { code: "unreadableFile" } });
    });

    it("goes on when the character is played in another account, or its file is gone", async () => {
      const all = await played([[T0, early]]);
      const other = `${OTHER_ACCOUNT}\\ER0000.sl2`;
      all.put(other, T0 + DAY, saveFile({ 0: late }, 5151));
      await all.game.backup(all.io, "");
      const [id] = await all.ids();
      expect(await all.episodes(id)).toHaveLength(2);
      all.io.files.delete(other);
      expect(await all.episodes(id)).toHaveLength(2);
    });

    it("leaves the New Game+ begun since as it was", async () => {
      const again = { ...late, cycle: 1, playtimeSec: 8 * HOUR };
      const all = await played([[T0, early], [T0 + DAY, late], [T0 + 2 * DAY, again]]);
      const [first, second] = await all.ids();
      const told = await all.episodes(second);
      expect((await all.episodes(first)).flatMap((e) => e.ids)).toContain("finished");
      all.put(live("sl2"), T0 + 3 * DAY, saveFile({ 0: early }));
      await all.game.backup(all.io, "");
      expect(await all.episodes(second)).toEqual(told);
      expect((await all.episodes(first)).flatMap((e) => e.ids)).not.toContain("finished");
    });
  });

  it("tells upgraded spirit ashes once, under their own name", async () => {
    const tiche = 0x40030d40;
    const { ids, episodes } = await played([
      [T0, { ...NEW_HERO, held: [tiche + 3] }],
      [T0 + DAY, { ...NEW_HERO, playtimeSec: 2 * HOUR, held: [tiche + 10] }],
      [T0 + 2 * DAY, { ...NEW_HERO, playtimeSec: 3 * HOUR, held: [tiche + 11] }],
    ]);
    const told = await episodes((await ids())[0]);
    expect(told.map((e) => e.told.filter((t) => t.startsWith("Spirit")))).toEqual([["Spirit ashes: Black Knife Tiche"], [], []]);
    expect(told[0].ids).toContain("spiritAshes-black-knife-tiche");
  });

  it("tells a Great Rune once, under either of its numbers", async () => {
    const [AS_WON, OTHER_FORM] = [0x40001fd4, 0x400000bf];
    const { ids, episodes } = await played([
      [T0, { ...NEW_HERO, held: [AS_WON] }],
      [T0 + DAY, { ...NEW_HERO, playtimeSec: NEW_HERO.playtimeSec + HOUR, held: [OTHER_FORM] }],
    ]);
    const runes = (told: string[]) => told.filter((t) => t.startsWith("Great Rune"));
    expect((await episodes((await ids())[0])).map((e) => runes(e.told))).toEqual([["Great Rune: Godrick's Great Rune"], []]);
    const other = await played([[T0, { ...NEW_HERO, held: [OTHER_FORM] }]]);
    expect(runes((await other.episodes((await other.ids())[0]))[0].told)).toEqual(["Great Rune: Godrick's Great Rune"]);
  });

  it("tells a shield as one, whatever its number", async () => {
    const SHIELD_OF_NIGHT = 0x0148d3b0;
    const { ids, episodes } = await played([[T0, { ...NEW_HERO, weapons: [DAGGER, SHIELD_OF_NIGHT] }]]);
    expect((await episodes((await ids())[0]))[0].told.slice(-2)).toEqual(["Weapon: Dagger", "Shield: Shield of Night"]);
  });

  it("makes a New Game+ another partie, without what it kept", async () => {
    const end = { ...NEW_HERO, playtimeSec: 80 * HOUR, regions: LONG_REGIONS, deaths: 100, flags: [GRACE, MARGIT, GODRICK, RENNALA], weapons: [DAGGER] };
    const { ids, episodes, game, io } = await played([
      [T0, end],
      [T0 + DAY, { ...end, cycle: 1, playtimeSec: 82 * HOUR, deaths: 103, flags: [GRACE, MARGIT], weapons: [DAGGER, BLACK_KNIFE] }],
    ]);
    const [first, second] = await ids();
    expect(second).toBe(`${first}-ng1`);
    expect((await game.listCharacters(io))[1].name).toBe("Brynja — New Game+");
    expect((await episodes(first))[0].ids).toContain("finished");
    const [again] = await episodes(second);
    expect(again).toMatchObject({ playtimeStartSec: 0, playtimeEndSec: 2 * HOUR });
    expect(again.isPlaytimeUnknown).toBeUndefined();
    // Bosses were taken back, so the one there was beaten again; graces, regions and items were not.
    expect(again.told).toEqual(["Deaths of the character since the start of this New Game+: 3 in all", "Defeated Margit, the Fell Omen, in Stormveil Castle", "Weapon: Black Knife"]);
  });

  it("takes nothing from an earlier run than the one just before", async () => {
    const start = { ...NEW_HERO, playtimeSec: 80 * HOUR, regions: LONG_REGIONS, deaths: 100 };
    const { ids, episodes } = await played([[T0, start], [T0 + DAY, { ...start, cycle: 2, playtimeSec: 200 * HOUR, deaths: 300 }]]);
    const [, third] = await ids();
    const [only] = await episodes(third);
    expect(only.ids).toEqual(expect.arrayContaining(["start-unknown", "deaths-300", "area-limgrave", `grace-${GRACE}`, "weapon-dagger"]));
    expect(only).toMatchObject({ playtimeEndSec: 200 * HOUR, isPlaytimeUnknown: true });
    expect(only.told[0]).toContain("may come from an earlier run");
  });

  it("says so when the run before a New Game+ is not known", async () => {
    const { ids, episodes } = await played([[T0, { ...NEW_HERO, cycle: 1 }], [T0 + DAY, { ...NEW_HERO, cycle: 1, playtimeSec: NEW_HERO.playtimeSec + HOUR }]]);
    const [start, next] = await episodes((await ids())[0]);
    expect(start.ids.slice(0, 2)).toEqual(["start-unknown", "deaths-2"]);
    // The counter also holds the run before; what is played since is known.
    expect([start.isPlaytimeUnknown, next.isPlaytimeUnknown]).toEqual([true, undefined]);
  });

  describe("the past", () => {
    /** Group and number of the achievements. */
    const [GODRICK_AT, MARGIT_AT, RENNALA_AT] = [[1, 4], [2, 10], [1, 18]] as const;
    const stats = (times: [achievement: readonly [number, number], atSec: number][]) => {
      const groups: Record<number, Record<number, number>> = {};
      for (const [[group, number], atSec] of times) groups[group] = { ...groups[group], [number]: atSec };
      return { [STEAM_STATS]: steamStats(groups) };
    };
    const hero: SlotFixture = { ...NEW_HERO, playtimeSec: 40 * HOUR, regions: LONG_REGIONS, flags: [MARGIT, GODRICK, RENNALA] };
    const PAST = stats([[MARGIT_AT, T0 - 20 * DAY], [GODRICK_AT, T0 - 20 * DAY + HOUR], [RENNALA_AT, T0 - 10 * DAY]]);
    const bosses = (ids: string[]) => ids.filter((i) => i.startsWith("boss")).map((i) => Number(i.slice(5)));

    it("dates the bosses only one character can have beaten", async () => {
      const { ids, episodes } = await played([[T0, hero], [T0 + DAY, { ...hero, playtimeSec: 42 * HOUR, level: 12 }]], PAST);
      const [id] = await ids();
      const told = await episodes(id);
      expect(told.map((e) => bosses(e.ids))).toEqual([[MARGIT, GODRICK], [RENNALA], [], []]);
      expect(told.map((e) => e.endRealMs / 1000 - T0)).toEqual([-20 * DAY + HOUR, -10 * DAY, 0, DAY]);
      // How long these sessions were is not known, nor what else was done in them.
      expect(told.map((e) => e.playtimeEndSec)).toEqual([undefined, undefined, undefined, 42 * HOUR]);
      expect(told[3].playtimeStartSec).toBe(40 * HOUR);
      expect(told[0].ids).toHaveLength(2);
      expect(told[2].ids).toContain(`rest-of-list-${40 * HOUR}`);
      expect(told[2].ids).toContain("weapon-dagger");
      expect(told[3].ids).toEqual([]);
    });

    it("keeps the saves of the session after them together", async () => {
      const { ids, episodes } = await played([[T0, hero], [T0 + 2 * HOUR, { ...hero, playtimeSec: 42 * HOUR }], [T0 + DAY, { ...hero, playtimeSec: 43 * HOUR }]], PAST);
      const told = await episodes((await ids())[0]);
      expect(told.map((e) => (e.endRealMs / 1000 - T0) / HOUR)).toEqual([-20 * 24 + 1, -240, 2, 24]);
    });

    it("dates nothing when another character of the account may have done it", async () => {
      const both = { 0: hero, 1: { ...hero, name: "Sigrun" } };
      const { ids, episodes, game, io } = setup({ [live("sl2")]: [T0, saveFile(both)] }, PAST);
      await game.backup(io, "");
      for (const id of await ids()) expect(await episodes(id)).toHaveLength(1);
    });

    it("dates nothing when two characters of the same name, little played, have it in one kind of save", async () => {
      const young = { ...hero, regions: LONG_REGIONS.slice(0, 5) };
      const { ids, episodes, game, io } = setup({ [live("sl2")]: [T0, saveFile({ 0: young, 1: { ...young, playtimeSec: 45 * HOUR } })] }, PAST);
      await game.backup(io, "");
      const both = await ids();
      expect(both).toHaveLength(2);
      for (const id of both) expect(await episodes(id)).toHaveLength(1);
    });

    it("dates a boss when the dates of the saves leave one character", async () => {
      // Sigrun had them already before that date.
      const sigrun = { ...hero, name: "Sigrun" };
      const all = await played([[T0 - 30 * DAY, sigrun], [T0, sigrun]], PAST);
      all.put(live("co2"), T0, saveFile({ 0: hero }));
      await all.game.backup(all.io, "");
      const [own, coop] = await all.ids();
      expect(await all.episodes(own)).toHaveLength(1);
      expect(await all.episodes(coop)).toHaveLength(3);
    });

    it("dates the same victory in the game's save and in the mod it was imported into", async () => {
      const all = setup({ [live("sl2")]: [T0, saveFile({ 0: hero })], [live("err")]: [T0 + DAY, saveFile({ 0: { ...hero, playtimeSec: 50 * HOUR } })] }, PAST);
      await all.game.backup(all.io, "");
      for (const id of await all.ids()) expect(await all.episodes(id)).toHaveLength(3);
    });

    it("dates nothing when a character little played may be another one of the same name in a mod", async () => {
      const young = { ...hero, regions: LONG_REGIONS.slice(0, 5) };
      const inMod = { ...young, playtimeSec: 50 * HOUR, regions: LONG_REGIONS.slice(0, 8) };
      const all = setup({ [live("sl2")]: [T0, saveFile({ 0: young })], [live("err")]: [T0 + DAY, saveFile({ 3: inMod })] }, PAST);
      await all.game.backup(all.io, "");
      const both = await all.ids();
      expect(both).toHaveLength(2);
      for (const id of both) expect(await all.episodes(id)).toHaveLength(1);

      // In the same slot, it goes on from it.
      const same = setup({ [live("sl2")]: [T0, saveFile({ 0: young })], [live("err")]: [T0 + DAY, saveFile({ 0: inMod })] }, PAST);
      await same.game.backup(same.io, "");
      for (const id of await same.ids()) expect(await same.episodes(id)).toHaveLength(3);

      // Without the boss after that date: the one of the mod did it, if they are two.
      const without = setup({ [live("sl2")]: [T0 - 5 * DAY, saveFile({ 0: { ...young, flags: [] } })], [live("co2")]: [T0 + DAY, saveFile({ 0: { ...hero, name: "Sigrun" } })], [live("err")]: [T0 + DAY, saveFile({ 3: inMod })] }, PAST);
      await without.game.backup(without.io, "");
      for (const id of await without.ids()) expect(await without.episodes(id)).toHaveLength(1);
    });

    it("dates nothing when a character without the boss may have beaten it and lost it since", async () => {
      const sigrun = { ...hero, name: "Sigrun", flags: [] };
      const later = [
        // A New Game+ took it back, or an earlier save was brought back.
        { ...sigrun, cycle: 1, playtimeSec: 60 * HOUR },
        { ...sigrun, playtimeSec: 30 * HOUR },
      ];
      for (const now of later) {
        const all = await played([[T0 - 40 * DAY, sigrun], [T0 - DAY, now]], PAST);
        all.put(live("co2"), T0, saveFile({ 0: hero }));
        await all.game.backup(all.io, "");
        const coop = (await all.ids()).find((id) => id.startsWith("co2"))!;
        expect(await all.episodes(coop)).toHaveLength(1);
      }
      // One who goes on without it has not beaten it.
      const all = await played([[T0 - 40 * DAY, sigrun], [T0 - DAY, { ...sigrun, playtimeSec: 60 * HOUR }]], PAST);
      all.put(live("co2"), T0, saveFile({ 0: hero }));
      await all.game.backup(all.io, "");
      expect(await all.episodes((await all.ids()).find((id) => id.startsWith("co2"))!)).toHaveLength(3);
    });

    it("dates nothing when a character split between two saves may have done it in either", async () => {
      const young = { ...hero, playtimeSec: 30 * HOUR, flags: [] };
      const all = await played([[T0 - 40 * DAY, young]], PAST);
      const wentTo = (region: number) => ({ ...hero, regions: [...LONG_REGIONS, region] });
      all.putAll({ [live("sl2")]: [T0, saveFile({ 0: wentTo(6102000) })], [live("err")]: [T0, saveFile({ 0: { ...wentTo(6200000), playtimeSec: 45 * HOUR } })] });
      await all.game.backup(all.io, "");
      for (const id of await all.ids()) expect((await all.episodes(id)).some((e) => e.playtimeEndSec === undefined)).toBe(false);
    });

    it("leaves out the achievements given together, and those too close to a save", async () => {
      const dates = stats([[MARGIT_AT, T0 - 20 * DAY], [GODRICK_AT, T0 - 20 * DAY + 5], [RENNALA_AT, T0 - HOUR]]);
      const { ids, episodes } = await played([[T0, hero]], dates);
      expect(await episodes((await ids())[0])).toHaveLength(1);
    });

    it("keeps what was decided when another character does the same later", async () => {
      const all = await played([[T0, hero]], PAST);
      const [id] = await all.ids();
      const before = await all.episodes(id);
      all.put(live("sl2"), T0 + DAY, saveFile({ 0: hero, 1: { ...hero, name: "Sigrun" } }));
      await all.game.backup(all.io, "");
      const [again, other] = await all.ids();
      expect((await all.episodes(again)).map((e) => [e.id, e.ids])).toEqual(before.map((e) => [e.id, e.ids]));
      expect(await all.episodes(other)).toHaveLength(1);
    });

    it("tells the past in one episode when Steam's file is damaged, and does not change its mind", async () => {
      const all = await played([[T0, hero]], { [STEAM_STATS]: Uint8Array.of(0, 99, 0, 42) });
      const [id] = await all.ids();
      expect(await all.episodes(id)).toHaveLength(1);
      all.io.files.set(STEAM_STATS, PAST[STEAM_STATS]);
      await all.game.backup(all.io, "");
      expect(await all.episodes(id)).toHaveLength(1);
    });

    it("keeps what was decided whichever file of a state is left, or found later", async () => {
      // The same playtime, with something else changed.
      const same = { ...hero, deaths: 3 };
      const dated = await played([[T0, hero], [T0 + 60, same]], PAST);
      const [id] = await dated.ids();
      const before = (await dated.episodes(id)).map((e) => e.id);
      expect(before).toHaveLength(3);
      const [oldest] = dated.copies().sort();
      dated.io.files.delete(`${BACKUP}\\${oldest}`);
      expect((await dated.episodes(id)).map((e) => e.id)).toEqual(before);

      const undated = await played([[T0, hero]], { [STEAM_STATS]: Uint8Array.of(0, 99, 0, 42) });
      undated.io.files.set(STEAM_STATS, PAST[STEAM_STATS]);
      undated.put(`${live("sl2")}.bak`, T0 - 60, saveFile({ 0: same }));
      await undated.game.backup(undated.io, "");
      expect(await undated.episodes(id)).toHaveLength(1);
    });

    it("fails rather than telling otherwise when the dates kept cannot be read", async () => {
      const { ids, game, io } = await played([[T0, hero]], PAST);
      const [id] = await ids();
      io.files.set(`${BACKUP}\\steam\\dates.json`, new TextEncoder().encode("{"));
      await expect(game.loadCharacter(io, id)).rejects.toMatchObject({ info: { code: "unreadableFile" } });
      await expect(game.backup(io, "")).rejects.toMatchObject({ info: { code: "unreadableFile" } });
    });

    it("dates nothing in a New Game+", async () => {
      const { ids, episodes } = await played([[T0, { ...hero, cycle: 1 }]], PAST);
      expect(await episodes((await ids())[0])).toHaveLength(1);
    });
  });
});
