import { describe, expect, it, vi } from "vitest";
import type { DialogueEntry } from "../src/core/types";
import { parsePlugin, readRecord } from "../src/core/games/bethesda/plugin";
import { parseStrings } from "../src/core/games/bethesda/strings";
import { readBsaFile } from "../src/core/games/skyrim/bsa";
import { decodeLz4Block, decodeLz4Frame } from "../src/core/games/skyrim/compression";
import { GameNames, refIdToForm, resolveDialogueNames } from "../src/core/games/skyrim/names";
import { parseSaveTables } from "../src/core/games/skyrim/saveFile";
import { bsa, compressed, FLAG_LOCALIZED, filesIo, hold, plugin, record, save, stringsFile, sub, text, u32, zstr } from "./skyrimFixtures";

describe("LZ4", () => {
  it("decodes literals and overlapping matches in a block", () => {
    const src = Uint8Array.from([0x32, ...text("abc"), 3, 0, 0x10, ...text("d")]);
    const dst = new Uint8Array(10);
    expect(decodeLz4Block(src, dst)).toBe(10);
    expect(new TextDecoder().decode(dst)).toBe("abcabcabcd");
  });

  it("decodes a frame with an uncompressed block", () => {
    const frame = Uint8Array.from([...u32(0x184d2204), 0x40, 0x40, 0, ...u32(0x80000003), ...text("xyz"), ...u32(0)]);
    expect(new TextDecoder().decode(decodeLz4Frame(frame, 3))).toBe("xyz");
  });
});

describe("parseSaveTables", () => {
  for (const useLz4 of [false, true]) {
    it(`reads plugins, light plugins and form ids (${useLz4 ? "LZ4" : "uncompressed"})`, () => {
      const tables = parseSaveTables(save({ plugins: ["Skyrim.esm", "Fjell.esp"], light: ["Tiny.esl"], formIds: [0x01000800, 0xfe000801], useLz4 }));
      expect(tables.plugins).toEqual(["Skyrim.esm", "Fjell.esp"]);
      expect(tables.lightPlugins).toEqual(["Tiny.esl"]);
      expect([...tables.formIds]).toEqual([0x01000800, 0xfe000801]);
    });
  }
});

describe("refIdToForm", () => {
  const tables = { plugins: ["Skyrim.esm", "Fjell.esp"], lightPlugins: ["Tiny.esl"], formIds: Uint32Array.from([0x01000800, 0xfe000801, 0xff000123]) };

  it("maps the first-plugin kind without any save", () => {
    expect(refIdToForm("42BF9E")).toEqual({ plugin: "Skyrim.esm", objectId: 0x02bf9e });
  });

  it("maps form table indexes to full and light plugins", () => {
    expect(refIdToForm("000001", tables)).toEqual({ plugin: "Fjell.esp", objectId: 0x800 });
    expect(refIdToForm("000002", tables)).toEqual({ plugin: "Tiny.esl", objectId: 0x801 });
  });

  it("gives up on created forms and missing tables", () => {
    expect(refIdToForm("000003", tables)).toBeNull();
    expect(refIdToForm("808CE9", tables)).toBeNull();
    expect(refIdToForm("000001")).toBeNull();
  });
});

describe("plugins and strings", () => {
  it("indexes own records and inflates compressed ones", async () => {
    const bytes = plugin(["Skyrim.esm"], 0, [
      ...compressed("NPC_", 0x01000801, sub("FULL", zstr("Guard"))),
      ...record("NPC_", 0x00000005, sub("FULL", zstr("Override"))),
    ]);
    const parsed = parsePlugin("Fjell.esp", bytes);
    expect([...parsed.ownRecords.keys()]).toEqual([0x801]);
    const rec = await readRecord(parsed, 0x801);
    expect(rec?.type).toBe("NPC_");
    expect(new TextDecoder().decode(rec?.subrecords[0].data)).toBe("Guard\0");
  });

  it("refuses a group too small to hold its own header", () => {
    const bytes = plugin(["Skyrim.esm"], 0, record("GRUP", 0, []));
    expect(() => parsePlugin("Fjell.esp", bytes)).toThrow(/^Malformed group in a plugin, at \d+$/);
  });

  it("reads a .strings table from a BSA archive", async () => {
    const table = stringsFile([[7, "Rivière-Claire"], [9, "Brynja"]]);
    const io = filesIo({ "D:\\Data\\Skyrim - Interface.bsa": bsa("strings", "skyrim_french.strings", table) });
    const bytes = await readBsaFile(io, "D:\\Data\\Skyrim - Interface.bsa", "Strings\\Skyrim_French.strings");
    expect(parseStrings(bytes!)).toEqual(new Map([[7, "Rivière-Claire"], [9, "Brynja"]]));
  });

  it("refuses an archive cut short, wherever it is, instead of taking it for one without the file", async () => {
    const whole = bsa("strings", "skyrim_french.strings", stringsFile([[9, "Brynja"]]));
    for (let length = 0; length < whole.length; length++) {
      const io = filesIo({ "D:\\Data\\Fjell.bsa": whole.subarray(0, length) });
      await expect(readBsaFile(io, "D:\\Data\\Fjell.bsa", "strings\\skyrim_french.strings"), String(length)).rejects.toThrow();
    }
  });
});

describe("GameNames.placeNames", () => {
  const data = "D:\\Data";

  function setup() {
    return filesIo({
      [`${data}\\Skyrim.esm`]: plugin([], FLAG_LOCALIZED, [
        ...record("CELL", 0x000400, [...sub("EDID", zstr("ValboisHall")), ...sub("FULL", u32(3))]),
      ]),
      [`${data}\\Strings\\skyrim_french.strings`]: stringsFile([[3, "Salle de Valbois"]]),
      [`${data}\\Fjell.esp`]: plugin(["Skyrim.esm"], 0, [
        ...compressed("CELL", 0x01000900, [...sub("EDID", zstr("FjellStartCell")), ...sub("FULL", zstr("???"))]),
        ...record("WRLD", 0x01000901, [...sub("EDID", zstr("FjellWorld")), ...sub("FULL", zstr("Fjell"))]),
        // An override of a Skyrim.esm cell: not where its name is defined.
        ...record("CELL", 0x00000400, [...sub("EDID", zstr("ValboisHall")), ...sub("FULL", zstr("Wrong"))]),
      ]),
    });
  }
  const sources = { dataDir: data, language: "french" };
  const ids = ["ValboisHall", "FjellStartCell", "FjellWorld", "Nowhere"];

  it("names cells and worldspaces from the plugin that defines them, null when they have no name", async () => {
    const names = await GameNames.open(setup(), sources);
    expect(await names!.placeNames(ids)).toEqual(
      new Map([["ValboisHall", "Salle de Valbois"], ["FjellStartCell", null], ["FjellWorld", "Fjell"], ["Nowhere", null]]),
    );
  });

  it("goes on after a place whose record is damaged", async () => {
    const io = setup();
    const damaged = record("CELL", 0x01000902, [...sub("EDID", zstr("Broken")), 1, 2, 3]);
    const world = record("WRLD", 0x01000901, [...sub("EDID", zstr("FjellWorld")), ...sub("FULL", zstr("Fjell"))]);
    io.files.set(`${data}\\Fjell.esp`, plugin(["Skyrim.esm"], 0, [...damaged, ...world]));
    const names = await GameNames.open(io, sources);
    expect((await names!.placeNames(ids)).get("FjellWorld")).toBe("Fjell");
  });

  it("looks again for a place while a plugin is held by another program, not for one in a damaged plugin", async () => {
    const io = setup();
    const { readBytes } = io;
    const fjell = `${data}\\Fjell.esp`;
    let reads = 0;
    let isLocked = true;
    io.readBytes = async (path, ...range) => {
      if (path === fjell) reads++;
      if (path === fjell && isLocked) throw new Error("locked");
      return readBytes(path, ...range);
    };
    const names = await GameNames.open(io, sources);
    expect(await names!.placeNames(["ValboisHall", "FjellWorld"])).toEqual(new Map([["ValboisHall", "Salle de Valbois"]]));
    isLocked = false;
    expect((await names!.placeNames(["FjellWorld"])).get("FjellWorld")).toBe("Fjell");

    io.files.set(fjell, new Uint8Array(200));
    const others = await GameNames.open(io, sources);
    expect((await others!.placeNames(["FjellWorld"])).get("FjellWorld")).toBeNull();
    reads = 0;
    await others!.placeNames(["FjellWorld"]);
    expect(reads).toBe(0);
  });

  it("names a place from another archive only while that of the interface is out of reach", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const io = setup();
    const interfaceArchive = `${data}\\Skyrim - Interface.bsa`;
    const inArchive = (name: string) => bsa("strings", "fjell_french.strings", stringsFile([[1, name]]));
    io.files.set(`${data}\\Fjell.esp`, plugin(["Skyrim.esm"], FLAG_LOCALIZED, record("WRLD", 0x01000901, [...sub("EDID", zstr("FjellWorld")), ...sub("FULL", u32(1))])));
    io.files.set(interfaceArchive, inArchive("Le Fjell"));
    io.files.set(`${data}\\Fjell.bsa`, inArchive("The Fell"));
    const place = async () => {
      const names = (await GameNames.open(io, sources))!;
      const found = await names.placeNames(["FjellWorld", "Nowhere"]);
      await names.save();
      return [...found];
    };
    const release = hold(io, interfaceArchive);
    expect(await place()).toEqual([["FjellWorld", "The Fell"], ["Nowhere", null]]);
    release();
    expect(await place()).toEqual([["FjellWorld", "Le Fjell"], ["Nowhere", null]]);
    vi.restoreAllMocks();
  });

  it("answers from its cache without scanning the plugins again", async () => {
    const io = setup();
    const first = await GameNames.open(io, sources);
    await first!.placeNames(ids);
    await first!.save();
    const fjell = `${data}\\Fjell.esp`;
    io.files.set(fjell, new Uint8Array(io.files.get(fjell)!.length));
    const names = await GameNames.open(io, sources);
    expect((await names!.placeNames(["FjellWorld"])).get("FjellWorld")).toBe("Fjell");
  });
});

describe("resolveDialogueNames", () => {
  const data = "D:\\Data";
  const savePath = "S:\\Save2.ess";

  function setup() {
    const skyrim = plugin([], FLAG_LOCALIZED, [
      ...record("ACHR", 0x000100, sub("NAME", u32(0x000200))),
      ...compressed("NPC_", 0x000200, [...sub("EDID", zstr("BrynjaNPC")), ...sub("FULL", u32(1))]),
      ...record("LCTN", 0x000300, sub("FULL", u32(2))),
    ]);
    const fjell = plugin(["Skyrim.esm"], 0, [
      ...record("ACHR", 0x01000800, sub("NAME", u32(0x01000801))),
      ...record("NPC_", 0x01000801, sub("FULL", zstr("Guard"))),
    ]);
    const dsd = JSON.stringify([{ form_id: "00000801|Fjell.esp", type: "NPC_ FULL", original: "Guard", string: "Garde" }]);
    return filesIo({
      [`${data}\\Skyrim.esm`]: skyrim,
      [`${data}\\Fjell.esp`]: fjell,
      [`${data}\\Strings\\skyrim_french.strings`]: stringsFile([[1, "Brynja"], [2, "Valbois"]]),
      [`${data}\\SKSE\\Plugins\\DynamicStringDistributor\\Fjell.esp\\fr.json`]: `\uFEFF${dsd}`,
      [savePath]: save({ plugins: ["Skyrim.esm", "Fjell.esp"], formIds: [0x01000800], useLz4: true }),
    });
  }

  const entries = (): DialogueEntry[] => [
    { key: "a", gameTime: 1, gameDateLabel: "", speakerId: "400100", locationId: "400300", lines: [] },
    { key: "b", gameTime: 2, gameDateLabel: "", speakerId: "000001", lines: [] },
    { key: "c", gameTime: 3, gameDateLabel: "", speaker: "Renamed", speakerId: "000001", lines: [] },
    { key: "d", gameTime: 4, gameDateLabel: "", speakerId: "808CE9", lines: [] },
  ];

  it("names speakers and places, keeping names Dialogue History recorded", async () => {
    const io = setup();
    const list = entries();
    await resolveDialogueNames(io, { dataDir: data, language: "french", savePath }, list);
    expect(list.map((e) => e.speaker)).toEqual(["Brynja", "Garde", "Renamed", undefined]);
    expect(list[0].location).toBe("Valbois");
  });

  it("answers from its cache while the plugins keep their size and date", async () => {
    const io = setup();
    await resolveDialogueNames(io, { dataDir: data, language: "french", savePath }, entries());
    // Unreadable now, but listed identically: only the cache can still name the guard.
    const fjell = `${data}\\Fjell.esp`;
    io.files.set(fjell, new Uint8Array(io.files.get(fjell)!.length));
    const list = entries();
    await resolveDialogueNames(io, { dataDir: data, language: "french", savePath }, list);
    expect(list[1].speaker).toBe("Garde");
  });

  it("rebuilds its cache when a plugin changes", async () => {
    const io = setup();
    await resolveDialogueNames(io, { dataDir: data, language: "french", savePath }, entries());
    io.files.set(
      `${data}\\Fjell.esp`,
      plugin(["Skyrim.esm"], 0, [
        ...record("ACHR", 0x01000800, sub("NAME", u32(0x01000801))),
        ...record("NPC_", 0x01000801, sub("FULL", zstr("Captain"))),
      ]),
    );
    io.files.delete(`${data}\\SKSE\\Plugins\\DynamicStringDistributor\\Fjell.esp\\fr.json`);
    const list = entries();
    await resolveDialogueNames(io, { dataDir: data, language: "french", savePath }, list);
    expect(list[1].speaker).toBe("Captain");
  });

  it("loses only the names of a mod that cannot be read, and finds them once it can", async () => {
    const io = setup();
    const fjell = `${data}\\Fjell.esp`;
    const good = io.files.get(fjell)!;
    // Cut inside its last record: an error for the whole plugin.
    io.files.set(fjell, good.subarray(0, good.length - 2));
    const list = entries();
    await resolveDialogueNames(io, { dataDir: data, language: "french", savePath }, list);
    expect(list.map((e) => e.speaker)).toEqual(["Brynja", undefined, "Renamed", undefined]);
    expect(list[0].location).toBe("Valbois");
    io.files.set(fjell, good);
    const again = entries();
    await resolveDialogueNames(io, { dataDir: data, language: "french", savePath }, again);
    expect(again[1].speaker).toBe("Garde");
  });

  it("does nothing without the game's data", async () => {
    const list = entries();
    await resolveDialogueNames(filesIo({}), { dataDir: data, language: "french" }, list);
    expect(list[0].speaker).toBeUndefined();
  });
});
