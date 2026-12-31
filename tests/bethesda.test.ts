import { describe, expect, it } from "vitest";
import { formOfRefId, readVsval } from "../src/core/games/bethesda/forms";
import { parsePlugin, parsePluginHeader, parseSubrecords, readRecordAt } from "../src/core/games/bethesda/plugin";
import { decodeHexName, parseNamePlaytime, parseNameTime } from "../src/core/games/bethesda/saveName";
import { parseStrings } from "../src/core/games/bethesda/strings";
import { FLAG_LOCALIZED, plugin, record, stringsFile, sub, u32, zstr } from "./skyrimFixtures";

describe("formOfRefId", () => {
  const formIds = Uint32Array.from([0x01000800, 0xfe001802, 0xfd010803, 0xff000123]);
  const tables = { plugins: ["Base.esm", "Fjell.esm"], lightPlugins: ["Tiny.esm", "Small.esm"], formIds };

  it("finds the plugin of each kind", () => {
    const withMedium = { ...tables, mediumPlugins: ["Coast.esm", "Harbour.esm"] };
    expect(formOfRefId(0x400012, withMedium)).toEqual({ plugin: "Base.esm", objectId: 0x12 });
    expect(formOfRefId(1, withMedium)).toEqual({ plugin: "Fjell.esm", objectId: 0x800 });
    expect(formOfRefId(2, withMedium)).toEqual({ plugin: "Small.esm", objectId: 0x802 });
    expect(formOfRefId(3, withMedium)).toEqual({ plugin: "Harbour.esm", objectId: 0x803 });
  });

  it("gives up on created forms, index 0 and plugins the save does not list", () => {
    expect(formOfRefId(4, tables)).toBeNull();
    expect(formOfRefId(0x800001, tables)).toBeNull();
    expect(formOfRefId(0, tables)).toBeNull();
    expect(formOfRefId(5, tables)).toBeNull();
    // Without medium plugins, this index is one of an ordinary plugin.
    expect(formOfRefId(3, tables)).toBeNull();
  });
});

describe("readVsval", () => {
  it("reads the three widths", () => {
    const view = new DataView(Uint8Array.from([5 << 2, 0x01, 0x04, 0x02, 0x00, 0x04, 0x00]).buffer);
    expect(readVsval(view, 0)).toEqual([5, 1]);
    expect(readVsval(view, 1)).toEqual([0x100, 3]);
    expect(readVsval(view, 3)).toEqual([0x10000, 7]);
  });
});

describe("plugins and texts", () => {
  it("reads a plugin's header alone, and a record from its place", async () => {
    const bytes = plugin(["Base.esm"], FLAG_LOCALIZED, record("NPC_", 0x01000801, sub("FULL", zstr("Guard"))));
    const header = parsePluginHeader(bytes.subarray(0, 200));
    expect(header).toMatchObject({ masters: ["Base.esm"], isLocalized: true });
    // The group's own header comes before its first record.
    const found = await readRecordAt(bytes, bytes.length - record("NPC_", 0, sub("FULL", zstr("Guard"))).length);
    expect(found.type).toBe("NPC_");
    expect(found.subrecords.map((s) => s.type)).toEqual(["FULL"]);
    expect(() => parsePluginHeader(new Uint8Array(40))).toThrow("Not a plugin");
  });

  it("refuses what ends before it should, rather than take the rest for absent", async () => {
    const npc = record("NPC_", 0x01000801, sub("FULL", zstr("Guard")));
    const whole = plugin(["Base.esm"], 0, npc);
    const headerSize = whole.length - npc.length - 24;
    expect(() => parsePlugin("Fjell.esm", whole)).not.toThrow();
    // A header cut short, a group that goes past the end, and one with the start of a record at its end.
    expect(() => parsePluginHeader(whole.subarray(0, headerSize - 1))).toThrow("Plugin cut short");
    expect(() => parsePlugin("Fjell.esm", whole.subarray(0, whole.length - 1))).toThrow(/^Malformed group/);
    for (const left of [1, 23]) {
      expect(() => parsePlugin("Fjell.esm", plugin(["Base.esm"], 0, [...npc, ...npc.slice(0, left)]))).toThrow(/^Malformed group/);
      expect(() => parsePlugin("Fjell.esm", Uint8Array.from([...whole, ...npc.slice(0, left)]))).toThrow(/^Malformed group/);
    }
    await expect(readRecordAt(Uint8Array.from(npc.slice(0, -1)), 0)).rejects.toThrow(/^Malformed/);
    const field = sub("FULL", zstr("Guard"));
    expect(parseSubrecords(Uint8Array.from(field))).toHaveLength(1);
    expect(() => parseSubrecords(Uint8Array.from(field.slice(0, -1)))).toThrow(/^Malformed/);
    expect(() => parseSubrecords(Uint8Array.from([...field, 1, 2, 3]))).toThrow(/^Malformed/);
  });

  it("refuses a table of texts cut short", () => {
    const table = stringsFile([[3, "Brynja"], [4, "Ulf"]]);
    expect(() => parseStrings(table.subarray(0, table.length - 1))).toThrow("Table of texts cut short");
    expect(() => parseStrings(table.subarray(0, table.length - 5))).toThrow("Table of texts cut short");
  });

  it("skips the length before each text of the prefixed tables", () => {
    const data = [...u32(7), ...zstr("Brynja")];
    const table = Uint8Array.from([...u32(1), ...u32(data.length), ...u32(3), ...u32(0), ...data]);
    expect(parseStrings(table, true)).toEqual(new Map([[3, "Brynja"]]));
    expect(parseStrings(stringsFile([[3, "Brynja"]]))).toEqual(new Map([[3, "Brynja"]]));
  });
});

describe("save names", () => {
  it("reads the name, the date and the playtime", () => {
    expect(decodeHexName("4272796E6A61")).toBe("Brynja");
    expect(parseNameTime("20260412183005")).toBe(new Date(2026, 3, 12, 18, 30, 5).getTime());
    expect(parseNameTime("20260412183005", true)).toBe(Date.UTC(2026, 3, 12, 18, 30, 5));
    expect(parseNamePlaytime("001234")).toBe(12 * 3600 + 34 * 60);
  });
});
