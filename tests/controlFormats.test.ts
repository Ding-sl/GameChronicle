import { describe, expect, it } from "vitest";
import { keyHex, scanRecords, type FactNames } from "../src/core/games/control/facts";
import { cityHash64, factKey, pathHash } from "../src/core/games/control/hash";
import { lz4Block } from "../src/core/games/lz4";
import { parseSaveFileName, parseSaveHeader, parseWorldFacts } from "../src/core/games/control/saveFile";
import { parseStringTable } from "../src/core/games/control/strings";
import { placeOf } from "../src/core/games/control/texts";
import { text, u32 } from "./skyrimFixtures";

const u64 = (n: bigint) => Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(8 * i)) & 0xffn));
const f64 = (x: number) => [...new Uint8Array(new Float64Array([x]).buffer)];
const utf16 = (s: string) => [...new Uint8Array(Uint16Array.from([...s].map((c) => c.charCodeAt(0))).buffer)];

describe("CityHash64", () => {
  // Reference values of CityHash64 v1.1 for prefixes of the printable ASCII range, twice.
  const input = new TextEncoder().encode(Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("").repeat(2));
  const cases: [number, bigint][] = [
    [0, 0x9ae16a3b2f90404fn],
    [1, 0x7cf2fae18e330853n],
    [4, 0xf193205049eda771n],
    [8, 0x91d9c6706d044825n],
    [16, 0x666a0210812f083cn],
    [17, 0xb689cd8a023f4ffcn],
    [32, 0xc414c249b4e43413n],
    [33, 0xefad8971d7b1fef5n],
    [64, 0x70ecf8f07828c715n],
    [65, 0x5f661e19d6cf9816n],
    [128, 0x792eb35baa8479afn],
    [150, 0xd11575aabf6fc402n],
  ];
  it.each(cases)("hashes %i bytes", (length, expected) => {
    expect(cityHash64(input.subarray(0, length))).toBe(expected);
  });

  it("keys a fact by its wf_ name", () => {
    expect(factKey("wf_1785b54ad9182f8e")).toBe(0x07eb025afcd848d1n);
  });
});

describe("pathHash", () => {
  it("is FNV-1a 64 over lower-cased bytes", () => {
    expect(pathHash("")).toBe(0xcbf29ce484222325n);
    expect(pathHash("quests/rescue_mission/completed_rescue_mission")).toBe(0x5443db1621b65ee6n);
    expect(pathHash("Quests/Rescue_Mission/completed_rescue_mission")).toBe(pathHash("quests/rescue_mission/completed_rescue_mission"));
  });
});

describe("lz4Block", () => {
  it("decodes literals and an overlapping match", () => {
    // "abc", then 6 bytes copied from 3 back, then the literal "X".
    const src = Uint8Array.from([0x32, ...text("abc"), 3, 0, 0x10, ...text("X")]);
    expect(new TextDecoder().decode(lz4Block(src, 10))).toBe("abcabcabcX");
  });

  it("refuses a block of the wrong size", () => {
    expect(() => lz4Block(Uint8Array.from([0x10, 65]), 2)).toThrow();
  });
});

describe("save files", () => {
  it("parses the four file names of a save", () => {
    expect(parseSaveFileName("slot-0_auto-3-persi-global")).toEqual({ slot: 0, save: "auto-3", part: "persi-global" });
    expect(parseSaveFileName("slot-2_key-123456789-header")).toEqual({ slot: 2, save: "key-123456789", part: "header" });
    expect(parseSaveFileName("slot-1_return-player")).toEqual({ slot: 1, save: "return", part: "player" });
    expect(parseSaveFileName("slot-0_auto-3-header.bak")).toBeNull();
  });

  it("reads the header: time, playtime, save point", () => {
    const path = "/zone_hiss/areas/hiss_nest/world_systems/save_points/save_spot_1";
    const bytes = new Uint8Array(0x31 + path.length);
    bytes.set(text("RMDB"));
    const view = new DataView(bytes.buffer);
    view.setUint32(0x14, 1_760_000_000, true);
    view.setUint32(0x29, 3_600, true);
    view.setUint32(0x2d, path.length, true);
    bytes.set(text(path), 0x31);
    expect(parseSaveHeader(bytes)).toEqual({ realTimeMs: 1_760_000_000_000, playtimeSec: 3_600, savePoint: path });
  });

  it("reads world facts: numbers then booleans", () => {
    const bytes = Uint8Array.from([
      ...text("RMDB"), ...new Array(12).fill(0), ...u32(0), ...u32(0),
      ...u32(1), ...u64(7n), ...f64(2.5),
      ...u32(2), ...u64(0x10n), 1, ...u64(0x20n), 0,
    ]);
    const facts = parseWorldFacts(bytes);
    expect(facts.numbers).toEqual(new Map([[7n, 2.5]]));
    expect(facts.flags).toEqual(new Map([[0x10n, true], [0x20n, false]]));
  });

  it("refuses a file that is not a save", () => {
    expect(() => parseWorldFacts(new Uint8Array(32))).toThrow();
  });
});

describe("string table", () => {
  it("reads UTF-8 keys and UTF-16 texts", () => {
    const entry = (key: string, value: string) => [...u32(key.length), ...text(key), ...u32(value.length), ...utf16(value)];
    const bytes = Uint8Array.from([...u32(2), ...entry("ZONE_HISS", "La zone"), ...entry("EMPTY", "")]);
    expect(parseStringTable(bytes)).toEqual(new Map([["ZONE_HISS", "La zone"], ["EMPTY", ""]]));
  });
});

describe("fact records in level bundles", () => {
  const record = (path: string, wf: string) => [
    ...u32(path.length), ...text(path), ...u64(pathHash(path)), ...new Array(14).fill(0xee), ...u32(19), ...text(wf),
  ];

  it("names each wf_ fact by the path recorded before it", () => {
    const bytes = Uint8Array.from([
      1, 2, 3,
      ...record("quests/app_heat/completed_app_heat", "wf_00000000000000aa"),
      ...record("quests/resonants/defeated_heat_resonant", "wf_00000000000000bb"),
    ]);
    const names: FactNames = new Map();
    scanRecords(bytes, 0, names);
    expect(names).toEqual(new Map([
      [keyHex(factKey("wf_00000000000000aa")), "quests/app_heat/completed_app_heat"],
      [keyHex(factKey("wf_00000000000000bb")), "quests/resonants/defeated_heat_resonant"],
    ]));
  });

  it("skips a record whose path does not match its hash", () => {
    const bytes = Uint8Array.from(record("quests/a/b", "wf_00000000000000aa"));
    bytes[4] = "x".charCodeAt(0); // path altered after hashing
    const names: FactNames = new Map();
    scanRecords(bytes, 0, names);
    expect(names.size).toBe(0);
  });
});

describe("place names", () => {
  const strings = new Map([
    ["ZONE_HISS", "La zone"],
    ["ZONE_FRONTLINE", "Central"],
    ["MAP_SIGNAGE_HISS_NEST", "Le nid"],
  ]);

  it("prefers the most specific known place, then the zone", () => {
    expect(placeOf("/zone_hiss/areas/hiss_nest/world_systems/save_points/save_spot_1", strings)).toBe("Le nid");
    expect(placeOf("/zone_hiss/areas/hiss_streets/world_systems/save_points/save_spot_3", strings)).toBe("La zone");
    expect(placeOf("/zone_frontline/areas/area_central_frontline/save_spot_3", strings)).toBe("Central");
  });

  it("gives no name to an unknown place", () => {
    expect(placeOf("/dungeon_unknown/key_moment_save", strings)).toBeUndefined();
  });
});
