import { describe, expect, it } from "vitest";
import { readGvas } from "../src/core/games/unreal/gvas";
import { readLocres } from "../src/core/games/unreal/locres";
import { readPakFile, readPakIndex } from "../src/core/games/unreal/pak";
import { filesIo } from "./skyrimFixtures";
import { binaryStruct, copyBlocks, gvasFile, int, locresFile, pakFile, props, structs, tag, Writer } from "./unrealFixtures";

describe("Unreal Engine files", () => {
  it("reads the properties of a save, nested ones included", () => {
    const body = props(
      int("Level", 12),
      tag("Name", ["StrProperty"], new Writer().fstring("Brynja").done()),
      structs("Trackers", "Tracker", [props(int("Count", 3)), props(int("Count", 5))]),
    );
    const file = gvasFile("/Script/Test.TestSave", body);
    expect(readGvas(new Writer().bytes(file).zeros(5).done())).toEqual({
      className: "/Script/Test.TestSave",
      end: file.length,
      props: { Level: 12, Name: "Brynja", Trackers: [{ Count: 3 }, { Count: 5 }] },
    });
  });

  it("skips a property of a type it does not know, and keeps the ones after it", () => {
    const body = props(tag("Odd", ["OddProperty"], new Writer().zeros(7).done()), int("Level", 12));
    expect(readGvas(gvasFile("/Script/Test.TestSave", body)).props).toEqual({ Odd: undefined, Level: 12 });
  });

  it("reads dates and tag lists, and skips the other binary structs", () => {
    const body = props(
      binaryStruct("SavedAt", "DateTime", new Writer().u64(638_000_000_000_000_000).done()),
      binaryStruct("Tags", "GameplayTagContainer", new Writer().i32(2).fstring("Quest.One").fstring("Quest.Two").done()),
      binaryStruct("Where", "Vector", new Writer().zeros(24).done()),
      int("Level", 12),
    );
    expect(readGvas(gvasFile("/Script/Test.TestSave", body)).props).toEqual({
      SavedAt: 638_000_000_000_000_000n,
      Tags: ["Quest.One", "Quest.Two"],
      Where: undefined,
      Level: 12,
    });
  });

  it("gives no value to a property cut short, and keeps the ones after it", () => {
    const body = props(
      binaryStruct("SavedAt", "DateTime", new Writer().zeros(4).done()),
      binaryStruct("Tags", "GameplayTagContainer", new Writer().i32(2).fstring("Quest.One").done()),
      tag("Name", ["StrProperty"], new Writer().i32(7).done()),
      tag("Trackers", ["ArrayProperty", ["IntProperty"]], new Writer().i32(2).i32(3).done()),
      int("Level", 12),
      binaryStruct("Last", "DateTime", new Writer().zeros(4).done()),
    );
    expect(readGvas(gvasFile("/Script/Test.TestSave", body)).props).toEqual({
      SavedAt: undefined,
      Tags: undefined,
      Name: undefined,
      Trackers: undefined,
      Level: 12,
      Last: undefined,
    });
  });

  it("refuses a file that is not a save", () => {
    expect(() => readGvas(new TextEncoder().encode("not a save at all"))).toThrow(/Not a GVAS save/);
  });

  it("reads the texts of the namespaces asked for", () => {
    const locres = locresFile({ Names: { Hero: "Brynja", Place: "Храм" }, Menus: { Unused: "Not kept" } });
    const texts = readLocres(locres, new Set(["Names"]));
    expect([...texts.keys()]).toEqual(["Names"]);
    expect(Object.fromEntries(texts.get("Names")!)).toEqual({ Hero: "Brynja", Place: "Храм" });
  });

  it("reads stored and Oodle files from a pak", async () => {
    const locres = locresFile({ CharacterText: { Promoter_Name: "Darius Pax" } });
    const pak = pakFile([
      { path: "Game/Content/Localization/Game/en/Game.locres", data: locres, oodleBlockSize: 64 },
      { path: "Game/Content/Other/Readme.txt", data: new TextEncoder().encode("stored") },
    ]);
    const io = { ...filesIo({ "P:\\a.pak": pak }), decompressOodle: copyBlocks };
    const index = await readPakIndex(io, "P:\\a.pak", pak.length, () => true);
    expect(await readPakFile(io, index, "Game/Content/Localization/Game/en/Game.locres")).toEqual(locres);
    expect(new TextDecoder().decode((await readPakFile(io, index, "game/content/other/readme.txt"))!)).toBe("stored");
    expect(await readPakFile(io, index, "Game/Missing.txt")).toBeNull();
    const withoutOodle = filesIo({ "P:\\a.pak": pak });
    await expect(readPakFile(withoutOodle, index, "Game/Content/Localization/Game/en/Game.locres")).rejects.toThrow(/only available in the app/);
  });
});
