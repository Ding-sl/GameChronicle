import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { Ba2Archive } from "../src/core/games/starfield/ba2";
import { GameFiles } from "../src/core/games/starfield/gameFiles";
import { parseSaveName, readHeader, unpackSave } from "../src/core/games/starfield/saveFile";
import { readJournalState, readSaidLines } from "../src/core/games/starfield/saveState";
import { fillText } from "../src/core/games/starfield/story";
import { filesIo, text } from "./skyrimFixtures";
import { ba2, base, DATA, gameFiles, line, listed, pack, place, player, quest, save, saveName } from "./starfieldFixtures";

describe("Starfield save names", () => {
  it("gives the character, the time in UTC, the playtime, the level and the universe", () => {
    const file = saveName("Autosave12", 13 * 60 + 5, "20260412183005", { universe: 2, level: 41 });
    expect(parseSaveName(file)).toEqual({
      file,
      characterId: "0A1B2C3D",
      characterName: "Brynja",
      realTimeMs: Date.UTC(2026, 3, 12, 18, 30, 5),
      playtimeSec: 13 * 3600 + 5 * 60,
      level: 41,
      universe: 2,
    });
  });

  it("knows the mark of a session played with mods, and leaves other files alone", () => {
    expect(parseSaveName(saveName("Save1", 5, "20260412183005", { mark: "M" }))?.characterName).toBe("Brynja");
    expect(parseSaveName(saveName("Quicksave0", 5, "20260412183005", { mark: "SM" }))?.characterName).toBe("Brynja");
    expect(parseSaveName("Save1_backup")).toBeNull();
  });
});

describe("Starfield saves", () => {
  it("unpacks chunks, packed or stored as they are", async () => {
    const body = [...text("abcabcabcabcabcabcabcabcabcabcabcabc"), 1, 2, 3, 4, 5];
    expect([...(await unpackSave(pack(body, 36)))]).toEqual(body);
  });

  it("keeps as it is a stored chunk that only looks like zlib", async () => {
    const looksPacked = [0x78, 0x9c, ...Array.from({ length: 30 }, (_, i) => (i * 73) % 251)];
    expect([...(await unpackSave(pack(looksPacked)))]).toEqual(looksPacked);
    // Even one that unpacks, when it does not give the size expected.
    const stream = [...deflateSync(Uint8Array.from(text("Brynja, Brynja")))];
    expect([...(await unpackSave(pack(stream)))]).toEqual(stream);
  });

  it("refuses a file cut short, impossible sizes and what is not a save", async () => {
    const bytes = save({ location: "Fjell - Harbour", chunkSize: 64 });
    await expect(readSaidLines(bytes.subarray(0, bytes.length - 40))).rejects.toThrow();
    const huge = Uint8Array.from(bytes);
    huge.fill(0xff, 0x20, 0x26);
    await expect(readSaidLines(huge)).rejects.toThrow(/impossible sizes/);
    await expect(readSaidLines(new Uint8Array(100))).rejects.toThrow(/Not a Starfield save/);
  });

  it("reads the versions with a known layout, and says which one it does not know", async () => {
    for (const version of [140, 143, 153]) expect((await readHeader(save({ version }))).version).toBe(version);
    await expect(readHeader(save({ version: 139 }))).rejects.toThrow("Save version 139 is not known");
    await expect(readSaidLines(save({ version: 154 }))).rejects.toThrow("Save version 154 is not known");
  });

  it("refuses a count of forms that the save cannot hold, before making room for them", async () => {
    // The last thing of the save is the count of its forms, none here.
    const body = await unpackSave(save());
    body.set([0xff, 0xff, 0xff, 0xff], body.length - 4);
    await expect(readSaidLines(pack([...body]))).rejects.toThrow(/the forms go past its end/);
  });

  it("lists the lines said by plugin, and the order of the quests", async () => {
    const state = await readSaidLines(
      save({
        location: "Fjell - Harbour",
        medium: ["Fjell.esm"],
        formIds: [0xfd000030],
        changes: [line(base(0x20)), line(base(0x21), false), line(listed(1)), quest({ ref: base(0x500), rank: 70 })],
      }),
    );
    expect(state).toEqual({
      location: "Fjell - Harbour",
      said: { "starfield.esm": [0x20], "fjell.esm": [0x30] },
      questRanks: { "starfield.esm|500": 70 },
    });
  });

  it("reads the quests, the places entered, the hero's forms and the counters", async () => {
    const state = await readJournalState(
      save({
        changes: [
          player([base(0x300)]),
          quest({ ref: base(0x500), flags: 3, stages: [10, 20], objectives: [[10, 3]], roles: [[2, base(0x200), base(0x201)]], rank: 1 }),
          quest({ ref: base(0x501), objectives: [[10, 0]] }),
          place(base(0x200), 12),
          place(base(0x201), 3, 0),
          place(base(0x202), 4, 10, [9]),
        ],
        statistics: { "People Killed": 4 },
      }),
    );
    expect(state).toEqual({
      quests: [
        {
          form: "starfield.esm|500", isEnabled: true, isCompleted: true, rank: 1, stages: [10, 20], objectives: [[10, 3]],
          aliases: [[2, "starfield.esm|200", "starfield.esm|201"]],
        },
      ],
      // Neither the one seen from orbit nor the one whose record has bytes nothing explains.
      places: [["starfield.esm|200", 12]],
      playerForms: ["starfield.esm|14", "starfield.esm|300"],
      statistics: { "People Killed": 4 },
      notUnderstood: 1,
    });
  });

  it("does not guess at a quest whose record is not understood", async () => {
    const bytes = save({ changes: [quest({ ref: base(0x500), objectives: [[10, 1]], rank: 5, extra: [1] })] });
    await expect(readJournalState(bytes)).rejects.toThrow(/not understood/);
    // The dialogue only needs it for its order.
    expect(await readSaidLines(bytes)).toMatchObject({ questRanks: {}, notUnderstood: 1 });
  });
});

describe("Starfield's own files", () => {
  it("reads files of an archive, packed or not", async () => {
    const io = filesIo({ "D:\\a.ba2": ba2({ "Strings\\One.txt": text("one"), "Strings\\Two.txt": text("two two two") }) });
    const archive = await Ba2Archive.open(io, "D:\\a.ba2");
    expect(new TextDecoder().decode((await archive.read("strings/one.txt"))!)).toBe("one");
    expect(new TextDecoder().decode((await archive.read("strings/two.txt"))!)).toBe("two two two");
    expect(await archive.read("strings/three.txt")).toBeNull();
    io.files.set("D:\\b.ba2", Uint8Array.from(text("BTDX\x07\0\0\0GNRL").concat(Array(20).fill(0))));
    await expect(Ba2Archive.open(io, "D:\\b.ba2")).rejects.toThrow(/not understood/);
  });

  it("refuses an archive whose names are cut short", async () => {
    const bytes = ba2({ "Strings\\One.txt": text("one") });
    await expect(Ba2Archive.open(filesIo({ "D:\\a.ba2": bytes.subarray(0, bytes.length - 2) }), "D:\\a.ba2")).rejects.toThrow("Archive cut short");
  });

  it("refuses a plugin that ends before it should, rather than take a record for absent", async () => {
    const whole = gameFiles()[`${DATA}\\Fjell.esm`];
    const at = Buffer.from(whole).indexOf("GRUP");
    const open = async (bytes: Uint8Array) => {
      const files = await GameFiles.open(filesIo({ ...gameFiles(), [`${DATA}\\Fjell.esm`]: bytes }), DATA, "en");
      const plugin = (await files.plugin("Fjell.esm"))!;
      return Promise.all([plugin.group("QUST"), plugin.group("NPC_")]);
    };
    expect((await open(whole))[0].records.size).toBeGreaterThan(0);
    for (const left of [1, 23]) {
      const grown = Uint8Array.from([...whole, ...whole.subarray(at, at + left)]);
      await expect(open(grown)).rejects.toThrow(/^Malformed/);
      // The same bytes inside the group.
      new DataView(grown.buffer).setUint32(at + 4, whole.length - at + left, true);
      await expect(open(grown)).rejects.toThrow(/^Malformed/);
    }
    // A file that stops inside a group: those that should follow are not absent.
    const cut = await GameFiles.open(filesIo({ ...gameFiles(), [`${DATA}\\Fjell.esm`]: whole.subarray(0, whole.length - 5) }), DATA, "en");
    await expect((await cut.plugin("Fjell.esm"))!.group("NPC_")).rejects.toThrow(/^Malformed/);
  });

  it("numbers the forms of a plugin after its masters of the same kind", async () => {
    const files = await GameFiles.open(filesIo(gameFiles()), DATA, "en");
    const plugin = (await files.plugin("fjell.esm"))!;
    expect(plugin.keyOf(0xfd000030)).toEqual({ plugin: "Fjell.esm", objectId: 0x30 });
    expect(plugin.keyOf(0x00000100)).toEqual({ plugin: "Starfield.esm", objectId: 0x100 });
    expect(plugin.formIdOf({ plugin: "FJELL.ESM", objectId: 0x30 })).toBe(0xfd000030);
    expect(plugin.formIdOf({ plugin: "starfield.esm", objectId: 0x100 })).toBe(0x100);
    expect(plugin.formIdOf({ plugin: "Other.esm", objectId: 1 })).toBeUndefined();
    expect(await files.plugin("Other.esm")).toBeNull();
  });

  it("fills in the texts as the player reads them", () => {
    const names = (role: string) => (role === "Target" ? "the mine" : null);
    expect(fillText("Find <Alias=Target> (<Global=A>/<Global=B>)", names)).toBe("Find the mine");
    expect(fillText("Ask <Alias.ShortName=Boss>, <b>now</b><br>or never", names)).toBe("Ask …, now or never");
    expect(fillText("Bring <Global=Count> ores", names)).toBe("Bring … ores");
  });
});
