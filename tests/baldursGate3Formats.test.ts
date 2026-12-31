import { describe, expect, it } from "vitest";
import { parseLsf, type LsfNode } from "../src/core/games/baldursgate3/lsf";
import { LarianPackage } from "../src/core/games/baldursgate3/package";
import { readStory, readSummary, SaveNotReadError } from "../src/core/games/baldursgate3/saveFile";
import { GameTexts, parseLoca } from "../src/core/games/baldursgate3/texts";
import {
  bool, CAMPAIGN, GAME, gameFiles, globals, loca, long, lsf, meta, node, num, pak, pakParts, partyJson, recentSave, save, str, T0, tr, uuid,
  type LsfOptions, type SaveFixture,
} from "./baldursGate3Fixtures";
import { filesIo } from "./skyrimFixtures";

const openPak = (bytes: Uint8Array) => LarianPackage.open(filesIo({ "S:\\a.pak": bytes }), "S:\\a.pak");
const FILES = { "a/one.txt": "Brynja opens the door.", "two.txt": "Nobody is there." };

describe("Larian packages", () => {
  it.each([["as they are", 0], ["with zlib", 1], ["with LZ4", 2], ["with Zstandard", 3]])("reads files stored %s", async (_, method) => {
    const opened = await openPak(pak(FILES, { method, priority: 7 }));
    expect(opened.names).toEqual(Object.keys(FILES));
    expect(opened.priority).toBe(7);
    expect(await opened.readText("a/one.txt")).toBe(FILES["a/one.txt"]);
    expect(await opened.readText("two.txt")).toBe(FILES["two.txt"]);
    expect(opened.has("three.txt")).toBe(false);
    await expect(opened.read("three.txt")).rejects.toThrow(/Missing/);
  });

  it("reads the files kept in another part, and tells a part that is missing or cut short", async () => {
    const [main, next] = pakParts(FILES, { inNextPart: ["two.txt"] });
    const io = filesIo({ "S:\\Big.pak": main, "S:\\Big_1.pak": next });
    const opened = await LarianPackage.open(io, "S:\\Big.pak");
    expect(opened.partCount).toBe(2);
    expect([await opened.readText("a/one.txt"), await opened.readText("two.txt")]).toEqual(Object.values(FILES));
    io.files.set("S:\\Big_1.pak", next.subarray(0, 5));
    await expect(opened.read("two.txt")).rejects.toThrow(/cut short/);
    io.files.delete("S:\\Big_1.pak");
    await expect(opened.read("two.txt")).rejects.toThrow(/missing/);
  });

  it("refuses what it does not know", async () => {
    await expect(openPak(new Uint8Array(100))).rejects.toThrow(/Not a Larian package/);
    await expect(openPak(pak(FILES, { version: 19 }))).rejects.toThrow(/version 19/);
    await expect(openPak(pak(FILES, { flags: 4 }))).rejects.toThrow(/Solid/);
    await expect((await openPak(pak(FILES, { method: 9 }))).read("two.txt")).rejects.toThrow(/compression 9/);
  });

  it("refuses a file cut short, wherever it is", async () => {
    const whole = pak(FILES);
    for (const length of [10, 60, whole.length - 200, whole.length - 1]) {
      await expect(openPak(whole.subarray(0, length))).rejects.toThrow();
    }
  });
});

const TREE = [
  node("First", { Count: num(7), Time: long(T0), IsOn: bool(true), Name: str("Brynja"), Text: tr("h1"), Id: uuid(CAMPAIGN) }, [
    node("Child", { Count: num(1) }),
    node("Other"),
    node("Child", { Count: num(2) }, [node("Leaf", { Name: str("deep") })]),
  ]),
  node("Second", { Name: str("") }),
];
const VARIANTS: LsfOptions[] = [5, 6, 7].flatMap((version) => [0, 1, 2].flatMap((layout) => [0, 2, 3].map((method) => ({ version, layout, method }))));

describe("Larian resources", () => {
  it.each(VARIANTS)("reads version $version, layout $layout, compression $method", (options) => {
    const roots = parseLsf(lsf(TREE, options));
    expect(roots.map((r) => r.name)).toEqual(["First", "Second"]);
    const [first] = roots;
    expect([first.number("Count"), first.number("Time"), first.flag("IsOn"), first.text("Name"), first.handle("Text"), first.text("Id")]).toEqual([
      7, T0, true, "Brynja", "h1", CAMPAIGN,
    ]);
    expect(first.children().map((c) => c.name)).toEqual(["Child", "Other", "Child"]);
    expect(first.children("Child").map((c) => c.number("Count"))).toEqual([1, 2]);
    expect(first.children("Child")[1].child("Leaf")?.text("Name")).toBe("deep");
    expect(roots[1].text("Name")).toBe("");
  });

  it.each([[0], [1]])("finds the nodes of one parent when others come between them (layout %s)", (layout) => {
    const branch = (name: string) => node(name, {}, [node("Leaf"), node("Twig", {}, [node("Leaf")]), node("Leaf")]);
    const [root, second] = parseLsf(lsf([node("Root", {}, [branch("A"), branch("B"), node("C")]), branch("D")], { layout }));
    expect(root.children().map((c) => c.name)).toEqual(["A", "B", "C"]);
    for (const parent of [...root.children().slice(0, 2), second]) expect(parent.children().map((c) => c.name)).toEqual(["Leaf", "Twig", "Leaf"]);
  });

  it.each([[0], [2], [3]])("passes over the keys, stored last (compression %s)", (method) => {
    const [first] = parseLsf(lsf(TREE, { method, keys: Array.from({ length: 40 }, (_, i) => i) }));
    expect([first.name, first.number("Count"), first.text("Name"), first.children().length]).toEqual(["First", 7, "Brynja", 3]);
  });

  it("tells a missing attribute from one of another type", () => {
    const [first] = parseLsf(lsf(TREE));
    expect([first.number("None"), first.flag("None"), first.text("None"), first.handle("None"), first.child("None")]).toEqual(Array(5).fill(undefined));
    const wrong: ((n: LsfNode) => unknown)[] = [(n) => n.number("Name"), (n) => n.flag("Count"), (n) => n.text("Text"), (n) => n.handle("Name")];
    for (const read of wrong) expect(() => read(first)).toThrow(/unexpected type/);
  });

  it("refuses what it does not know, or is cut short", () => {
    expect(() => parseLsf(new Uint8Array(100))).toThrow(/Not a Larian resource/);
    for (const version of [4, 8]) expect(() => parseLsf(lsf(TREE, { version }))).toThrow(/is not read/);
    expect(() => parseLsf(lsf(TREE, { method: 0 }).map((b, i) => (i === 56 ? 9 : b)))).not.toThrow();
    expect(() => parseLsf(lsf(TREE).map((b, i) => (i === 56 ? 9 : b)))).toThrow(/compression 9/);
    const whole = lsf(TREE);
    for (let length = 0; length < whole.length; length += 7) expect(() => parseLsf(whole.subarray(0, length))).toThrow();
  });
});

const FIXTURE: SaveFixture = {
  time: T0,
  minutes: 90,
  clock: 600,
  talks: [{ file: "MILL_Ulf", at: 500, day: 2, region: "r_valley", lines: [{ text: "t_lost", by: "n_ulf", speaker: 1 }, { text: "", roll: { isSuccess: true, ability: 4, skill: 7 } }] }],
  quests: { MILL_Bell: { steps: ["Ask", "Seen"], objective: "FindBell" } },
  flags: ["57d93a1d-4400-4307-845f-25d9a250d332"],
};
const PATH = "S:\\a.lsv";

describe("Baldur's Gate 3 saves", () => {
  it.each([["of the first versions", save], ["of the recent versions", recentSave]])("reads those %s", async (_, build) => {
    const io = filesIo({ [PATH]: build(FIXTURE) });
    const { header, ...summary } = await readSummary(io, PATH);
    expect(summary).toEqual({
      campaignId: CAMPAIGN, hero: "Brynja", realTimeMs: T0 * 1000, place: "MILL_Yard", difficulty: ["DifficultyMedium"],
      party: [{ origin: "Generic", level: 3, classes: [{ main: "Bard", sub: "LoreCollege" }] }],
    });
    const story = await readStory(io, PATH);
    expect(story.header).toBe(header);
    expect(story).toMatchObject({ playtimeSec: 5400, clockSec: 600, quests: [{ id: "MILL_Bell", isUnlocked: true, isClosed: false, objective: "FindBell", steps: ["Ask", "Seen"] }] });
    expect([...story.flags]).toEqual(FIXTURE.flags);
    expect(story.log).toMatchObject([
      { name: "MILL_Ulf", clockSec: 500, day: 2, regionId: "r_valley", lines: [
        { textId: "t_lost", nameId: "n_ulf", isPlayer: false, isNarrator: false, speaker: "F", listener: "M" },
        { roll: { isSuccess: true, isPassive: false, ability: 4, skill: 7 } },
      ] },
    ]);
  });

  it("does with a guest of the party, who has no class", async () => {
    const io = filesIo({ [PATH]: save({ ...FIXTURE, party: [{ Origin: "", Level: 2 }] }) });
    expect((await readSummary(io, PATH)).party).toEqual([{ origin: "", level: 2, classes: [] }]);
  });

  it("refuses a save that lacks something it needs, rather than tell nothing of it", async () => {
    const parts = { "meta.lsf": lsf(meta(FIXTURE)), "SaveInfo.json": partyJson(FIXTURE), "Globals.lsf": lsf(globals(FIXTURE)) };
    const errors = async (files: Record<string, Uint8Array | string>) => {
      const io = filesIo({ [PATH]: pak(files) });
      return [await readSummary(io, PATH).catch((e: Error) => e.message), await readStory(io, PATH).catch((e: Error) => e.message)];
    };
    expect((await errors({ ...parts, "meta.lsf": lsf([node("MetaData", {}, [node("MetaData")])]) }))[0]).toMatch(/GameSessionID/);
    expect((await errors({ ...parts, "SaveInfo.json": "{}" }))[0]).toMatch(/not understood/);
    expect((await errors({ "meta.lsf": parts["meta.lsf"], "Globals.lsf": parts["Globals.lsf"] }))[0]).toMatch(/SaveInfo.json/);
    const [control, journal, helper] = globals(FIXTURE);
    expect((await errors({ ...parts, "Globals.lsf": lsf([control, helper]) }))[1]).toMatch(/Journal/);
    expect((await errors({ ...parts, "Globals.lsf": lsf([control, journal]) }))[1]).toMatch(/OsirisVariableHelper/);
    expect((await errors({ ...parts, "Globals.lsf": lsf([journal, helper]) }))[1]).toMatch(/GameControl/);
  });

  it("refuses what could not name a folder or a file of its own", async () => {
    const campaignOf = async (GameSessionID: string, more = {}) => {
      const roots = meta({ ...FIXTURE, campaign: GameSessionID });
      Object.assign(roots[0].children![0].attributes!, more);
      return (await readSummary(filesIo({ [PATH]: pak({ "meta.lsf": lsf(roots), "SaveInfo.json": partyJson(FIXTURE) }) }), PATH)).campaignId;
    };
    expect(await campaignOf(CAMPAIGN.toUpperCase())).toBe(CAMPAIGN);
    for (const id of ["", "..\\..\\elsewhere", `${CAMPAIGN}\\..`, `${CAMPAIGN}0`]) await expect(campaignOf(id)).rejects.toThrow(/GameSessionID/);
    for (const time of [[32, Array(8).fill(255)], [7, [0, 0, 0, 0, 0, 0, 0xf8, 0x3f]]]) await expect(campaignOf(CAMPAIGN, { SaveTime: time })).rejects.toThrow(/SaveTime/);
  });

  it("tells a save it could not read from one it does not understand", async () => {
    const io = filesIo({ [PATH]: save(FIXTURE) });
    const locked = { ...io, readBytes: async () => Promise.reject(new Error("locked")) };
    await expect(readSummary(locked, PATH)).rejects.toBeInstanceOf(SaveNotReadError);
    // The game puts another save in its place while it is read.
    let reads = 0;
    const replaced = { ...io, readBytes: async (path: string, max?: number, at?: number) => {
      if (++reads === 3) io.files.set(PATH, save({ ...FIXTURE, minutes: 91 }));
      return io.readBytes(path, max, at);
    } };
    await expect(readStory(replaced, PATH)).rejects.toBeInstanceOf(SaveNotReadError);
    // It is erased, or replaced, at any moment: while the package is opened too.
    for (const change of [() => io.files.delete(PATH), () => io.files.set(PATH, recentSave({ ...FIXTURE, minutes: 99 }))]) {
      for (const read of [readSummary, readStory]) {
        for (let at = 1; ; at++) {
          io.files.set(PATH, save(FIXTURE));
          let count = 0;
          const changing = { ...io, readBytes: async (path: string, max?: number, from?: number) => {
            if (++count === at) change();
            return io.readBytes(path, max, from);
          } };
          const error = await read(changing, PATH).then(() => null, (e: unknown) => e);
          if (count < at) break;
          // Replaced before anything was read of it, it is just another save.
          if (error || at > 1) expect(error, `read ${at}`).toBeInstanceOf(SaveNotReadError);
        }
      }
    }
    await expect(readStory(filesIo({ [PATH]: pak({ "Globals.lsf": "nothing" }) }), PATH)).rejects.not.toBeInstanceOf(SaveNotReadError);
  });
});

describe("Baldur's Gate 3 texts", () => {
  it("reads the texts asked for", () => {
    const table = loca({ h1: "One", h2: "Two, « été »" });
    expect(parseLoca(table, new Set(["h2", "h3"]))).toEqual(new Map([["h2", "Two, « été »"]]));
    expect(() => parseLoca(table.subarray(0, table.length - 3), new Set())).toThrow(/cut short/);
    expect(() => parseLoca(new Uint8Array(30), new Set())).toThrow(/Not a text table/);
  });

  it("takes the version said to the listener, and the common one otherwise", async () => {
    const texts = await GameTexts.open(filesIo(gameFiles()), GAME, "fr");
    await texts.load(["t_thanks", "t_lost"]);
    const said = (textId: string, listener: "M" | "F" | "X") => texts.speech({ textId, speaker: "M", listener });
    expect([said("t_thanks", "M"), said("t_thanks", "F"), said("t_thanks", "X")]).toEqual(["Tu es fatigué, l'ami.", "Tu es fatiguée, l'amie.", "Tu es fatigué, l'ami."]);
    expect(texts.speech({ textId: "t_thanks", speaker: "F", listener: "F" })).toBe("Tu es fatiguée, l'amie.");
    expect(said("t_lost", "F")).toBe("La cloche a disparu.");
    expect(texts.language).toBe("fr");
  });

  it("falls back on English for a language that is not installed, but not for one it cannot read", async () => {
    const russian = await GameTexts.open(filesIo(gameFiles()), GAME, "ru");
    await russian.load(["t_lost"]);
    expect([russian.language, russian.text("t_lost")]).toEqual(["en", "The bell is gone. <i>Nobody</i> saw it."]);
    const damaged = { ...gameFiles(), [`${GAME}\\Data\\Localization\\French\\French.pak`]: new Uint8Array(100) };
    await expect(GameTexts.open(filesIo(damaged), GAME, "fr")).rejects.toThrow(/Not a Larian package/);
  });
});
