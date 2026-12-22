import { describe, expect, it } from "vitest";
import { parseHeader, readOutcomes, readQuestTree, readState } from "../src/core/games/kingdomcome2/saveFile";
import { parseXml, scanXml } from "../src/core/games/kingdomcome2/xml";
import { ZipArchive } from "../src/core/games/kingdomcome2/zip";
import { save, zip } from "./kingdomCome2Fixtures";
import { filesIo } from "./skyrimFixtures";

const PLAYED = { "valley/bell1/talk": { seq1: 1000, seq2: 3000 }, "open_world/greetings/hello": { seq1: 5 } };
const LOGS = { "valley/bell1/find": { Started: 1500 } };
const FILE = save({ time: 1_700_000_000, hours: 2.5, location: "location_mill", played: PLAYED, logs: LOGS, completed: ["a", "b"] });
const reader = (file: Uint8Array) => async (length: number) => file.subarray(0, length);

describe("Kingdom Come saves", () => {
  it("reads the description, even cut after its first element", () => {
    const expected = { realTimeMs: 1_700_000_000_000, playtimeSec: 9000, locationKey: "location_mill" };
    expect(parseHeader(FILE)).toEqual(expected);
    const cut = new TextDecoder("latin1").decode(FILE).indexOf("<Mods/>");
    expect(parseHeader(FILE.subarray(0, cut))).toEqual(expected);
  });

  it("reads what was played and written in the journal, without the open world's generic lines", async () => {
    expect(await readQuestTree(reader(FILE))).toEqual({
      sequences: [
        { dialog: "valley/bell1/talk", name: "seq1", time: 1000 },
        { dialog: "valley/bell1/talk", name: "seq2", time: 3000 },
      ],
      logs: [{ objective: "valley/bell1/find", name: "Started", time: 1500 }],
    });
  });

  it("reads the finished quests; a save without any has none", async () => {
    expect(readOutcomes(await readState(FILE))).toEqual({ completed: ["a", "b"], failed: [] });
  });

  it("refuses other files and cut ones, rather than telling less", async () => {
    expect(() => parseHeader(new Uint8Array(64))).toThrow("Not a Kingdom Come save");
    await expect(readState(FILE.subarray(0, FILE.length - 80))).rejects.toThrow("Save cut short");
    await expect(readQuestTree(reader(FILE.subarray(0, FILE.length - 700)))).rejects.toThrow();
  });

  it("refuses a block that says too much", async () => {
    const wrong = FILE.slice();
    const headerLength = new DataView(wrong.buffer).getUint32(4, true);
    new DataView(wrong.buffer).setUint32(8 + headerLength, 0x7fffffff, true);
    await expect(readState(wrong)).rejects.toThrow("Save block not read");
  });
});

describe("XML", () => {
  it("reads elements, attributes and entities, and passes over comments", () => {
    expect(parseXml('<?xml version="1.0"?><a x="1 &lt; 2"><!-- <b> --><c y="&#233;"/></a>')).toEqual({
      tag: "a",
      attributes: { x: "1 < 2" },
      children: [{ tag: "c", attributes: { y: "é" }, children: [] }],
    });
  });

  it("refuses what is not balanced", () => {
    const visitor = { open: () => undefined, close: () => undefined };
    expect(() => scanXml("<a><b></a>", visitor)).toThrow("Unbalanced");
    expect(() => scanXml("<a><b/>", visitor)).toThrow("cut short");
  });
});

describe("zip archives", () => {
  const open = (bytes: Uint8Array) => ZipArchive.open(filesIo({ "G:\\a.pak": bytes }), "G:\\a.pak", bytes.length);

  it("reads stored and deflated files, whatever the case of their name", async () => {
    const archive = await open(zip({ "Dir/One.xml": "one", "Dir/two.xml": "two two two two" }, ["Dir/One.xml"]));
    expect(await archive.readText("dir/one.xml")).toBe("one");
    expect(await archive.readText("Dir/Two.xml")).toBe("two two two two");
    expect(await archive.readText("Dir/three.xml")).toBeNull();
    expect(archive.list("dir/")).toEqual(["dir/one.xml", "dir/two.xml"]);
  });

  it("reads a file that lies over two windows", async () => {
    const long = "0123456789abcdef".repeat(65_000);
    const archive = await open(zip({ "a.txt": long, "b.txt": long.slice(5) }, ["a.txt", "b.txt"]));
    expect((await archive.readText("b.txt")) === long.slice(5)).toBe(true);
  });

  it("refuses what is not a zip", async () => {
    await expect(open(new Uint8Array(100))).rejects.toThrow("Not a zip archive");
  });
});
