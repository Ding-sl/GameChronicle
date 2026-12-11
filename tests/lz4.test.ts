import { describe, expect, it } from "vitest";
import { lz4Block } from "../src/core/games/lz4";

const decode = (bytes: number[], size: number) => [...lz4Block(Uint8Array.from(bytes), size)];

describe("lz4Block", () => {
  it("decodes literals, copies and overlapping copies", () => {
    // "abc", 6 bytes from 3 back (overlapping), then "d".
    expect(decode([0x32, 97, 98, 99, 3, 0, 0x10, 100], 10)).toEqual([97, 98, 99, 97, 98, 99, 97, 98, 99, 100]);
    // 16 literals: 15, then 1 more.
    expect(decode([0xf0, 1, ...new Array<number>(16).fill(7)], 16)).toEqual(new Array<number>(16).fill(7));
  });

  it.each([
    ["missing literals", [0x20, 0x61], 2],
    ["a length that stops short", [0xf0, 255], 270],
    ["a copy without its distance", [0x10, 0x61, 1], 5],
    ["a copy from nowhere", [0x10, 0x61, 0, 0], 5],
    ["a copy from before the start", [0x10, 0x61, 2, 0], 5],
    ["too many bytes", [0x10, 0x61, 1, 0], 3],
    ["too few bytes", [0x10, 0x61], 2],
  ])("refuses %s", (_name, bytes, size) => {
    expect(() => decode(bytes, size)).toThrow(/LZ4/);
  });
});
