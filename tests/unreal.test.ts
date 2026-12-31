import { describe, expect, it } from "vitest";
import { readGvas } from "../src/core/games/unreal/gvas";
import { openIoStore, readIoStoreFiles } from "../src/core/games/unreal/ioStore";
import { readLocres } from "../src/core/games/unreal/locres";
import { readPakFile, readPakIndex } from "../src/core/games/unreal/pak";
import { filesIo } from "./skyrimFixtures";
import {
  binaryStruct,
  copyBlocks,
  gvasFile,
  int,
  ioStore,
  locresFile,
  pakFile,
  props,
  shortGvasFile,
  shortInt,
  shortStruct,
  shortStructs,
  shortTag,
  structs,
  tag,
  Writer,
} from "./unrealFixtures";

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

  it("reads the properties of an Unreal Engine 4 save", () => {
    const map = new Writer().i32(0).i32(1).i32(4).bytes(props(shortInt("Count", 9))).done();
    const body = props(
      shortInt("Level", 12),
      shortTag("IsHard", "BoolProperty", [], Uint8Array.of(1)),
      shortTag("State", "EnumProperty", ["EState"], new Writer().fstring("EState::Done").done()),
      shortTag("Kind", "ByteProperty", ["None"], Uint8Array.of(5)),
      shortTag("Raw", "ArrayProperty", ["ByteProperty"], new Writer().i32(2).u8(1).u8(2).done()),
      shortTag("Seen", "SetProperty", ["NameProperty"], new Writer().i32(0).i32(2).fstring("One").fstring("Two").done()),
      shortStruct("Where", "Vector", new Writer().zeros(12).done()),
      shortStruct("SavedAt", "DateTime", new Writer().u64(638_000_000_000_000_000).done()),
      shortStructs("Trackers", "Tracker", [props(shortInt("Count", 3)), props(shortInt("Count", 5))]),
      shortTag("ByNumber", "MapProperty", ["IntProperty", "StructProperty"], map),
      shortTag("Name", "StrProperty", [], new Writer().fstring("Brynja").done()),
    );
    const file = shortGvasFile("/Script/Test.TestSave", body);
    expect(readGvas(file)).toEqual({
      className: "/Script/Test.TestSave",
      end: file.length,
      props: {
        Level: 12,
        IsHard: true,
        State: "EState::Done",
        Kind: 5,
        Raw: Uint8Array.of(1, 2),
        Seen: ["One", "Two"],
        Where: undefined,
        SavedAt: 638_000_000_000_000_000n,
        Trackers: [{ Count: 3 }, { Count: 5 }],
        ByNumber: [[4, { Count: 9 }]],
        Name: "Brynja",
      },
    });
  });

  it("leaves without a value what an Unreal Engine 4 tag does not say enough about", () => {
    const vectors = new Writer().i32(0).i32(1).zeros(12).done();
    const body = props(shortTag("Points", "SetProperty", ["StructProperty"], vectors), shortInt("Level", 12));
    expect(readGvas(shortGvasFile("/Script/Test.TestSave", body)).props).toEqual({ Points: undefined, Level: 12 });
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
    expect(readLocres(locresFile({ Names: { Hero: "Brynja", Place: "Храм" } }, 4), new Set(["Names"]))).toEqual(texts);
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

  it("reads the files asked for from an IoStore archive, over several blocks", async () => {
    const files = {
      "Game/A/One.uasset": Uint8Array.from({ length: 1000 }, (_, i) => i % 251),
      "Game/A/B/Two.uasset": Uint8Array.of(1, 2, 3),
      "Game/C/Three.uasset": new Uint8Array(300).fill(9),
      "Game/C/Unused.uasset": new Uint8Array(10),
    };
    const { utoc, ucas } = ioStore(files);
    const io = { ...filesIo({ "P:\\a.utoc": utoc, "P:\\a.ucas": ucas }), decompressOodle: copyBlocks };
    const read = await readIoStoreFiles(io, await openIoStore(io, "P:\\a.utoc", (path) => !path.includes("Unused")));
    const { "Game/C/Unused.uasset": _, ...wanted } = files;
    expect(Object.fromEntries([...read].sort())).toEqual(Object.fromEntries(Object.entries(wanted).sort()));
    const store = await openIoStore(io, "P:\\a.utoc", () => true);
    expect([...(await readIoStoreFiles(io, store, ["Game/A/B/Two.uasset"]))]).toEqual([["Game/A/B/Two.uasset", Uint8Array.of(1, 2, 3)]]);
    await expect(readIoStoreFiles(io, store, ["Game/Missing.uasset"])).rejects.toThrow(/missing/);
  });

  it("refuses an encrypted archive", async () => {
    const { utoc } = ioStore({ "Game/A.uasset": Uint8Array.of(1) }, { flags: 2 });
    await expect(openIoStore(filesIo({ "P:\\a.utoc": utoc }), "P:\\a.utoc", () => true)).rejects.toThrow(/encrypted/);
  });
});
