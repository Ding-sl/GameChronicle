import { describe, expect, it } from "vitest";
import { lz4Block, lz4Frame } from "../src/core/games/lz4";

const decode = (bytes: number[], size: number) => [...lz4Block(Uint8Array.from(bytes), size)];

describe("lz4Block", () => {
  it("decodes literals, copies and overlapping copies", () => {
    // "abc", 6 bytes from 3 back (overlapping), then "d".
    expect(decode([0x32, 97, 98, 99, 3, 0, 0x10, 100], 10)).toEqual([97, 98, 99, 97, 98, 99, 97, 98, 99, 100]);
    // 16 literals: 15, then 1 more.
    expect(decode([0xf0, 1, ...new Array<number>(16).fill(7)], 16)).toEqual(new Array<number>(16).fill(7));
  });

  it("decodes runs of every length, whether they repeat themselves or not", () => {
    /** What goes on after the token for a length it cannot hold. */
    const more = (length: number) => (length < 15 ? [] : [...Array.from({ length: Math.floor((length - 15) / 255) }, () => 255), (length - 15) % 255]);
    const sequence = (literals: number[], distance: number, length: number) => [
      (Math.min(literals.length, 15) << 4) | Math.min(length - 4, 15), ...more(literals.length), ...literals, distance & 255, distance >> 8, ...more(length - 4),
    ];
    const lengths = [4, 18, 19, 31, 32, 33, 34, 290, 600];
    for (const count of [1, 14, 15, 16, 31, 32, 33, 280]) {
      const literals = Array.from({ length: count }, (_, i) => (i * 7 + 1) & 255);
      for (const length of lengths) {
        for (const distance of new Set([1, Math.min(3, count), count])) {
          const whole = [...literals];
          for (let i = 0; i < length; i++) whole.push(whole[whole.length - distance]);
          const block = [...sequence(literals, distance, length), 0x10, 99];
          expect(decode(block, whole.length + 1), `${count} ${distance} ${length}`).toEqual([...whole, 99]);
        }
      }
    }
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

const u32 = (value: number) => [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24];
const HEADER = [...u32(0x184d2204), 0x40, 0x40, 0];
/** "abc", then 6 bytes from 3 back. */
const FIRST = [0x32, 97, 98, 99, 3, 0, 0x10, 100];
/** Copies 4 bytes from 10 back, in the block before, then "e". */
const SECOND = [0x00, 10, 0, 0x10, 101];
const STORED = [102, 103];
const stored = (bytes: number[]) => [...u32((0x80000000 | bytes.length) >>> 0), ...bytes];
const packed = (bytes: number[]) => [...u32(bytes.length), ...bytes];
const FRAME = [...HEADER, ...packed(FIRST), ...packed(SECOND), ...stored(STORED), ...u32(0)];
const TEXT = "abcabcabcdabcaefg";
const frame = (bytes: number[], size = TEXT.length) => new TextDecoder().decode(lz4Frame(Uint8Array.from(bytes), size));

describe("lz4Frame", () => {
  it("decodes blocks that go on from one to the next, and stored ones", () => {
    expect(frame(FRAME)).toBe(TEXT);
  });

  it("passes over checksums, and refuses a content size that is not the one expected", () => {
    const sum = [1, 2, 3, 4];
    const sized = (low: number, high: number) => [...u32(0x184d2204), 0x5c, 0x40, ...u32(low), ...u32(high), 0];
    const header = sized(2, 0);
    expect(frame([...header, ...stored(STORED), ...sum, ...u32(0), ...sum], 2)).toBe("fg");
    for (const last of [[], sum.slice(1)]) {
      expect(() => frame([...header, ...stored(STORED), ...sum, ...u32(0), ...last], 2)).toThrow("LZ4 frame cut short");
    }
    for (const other of [sized(3, 0), sized(2, 1)]) {
      expect(() => frame([...other, ...stored(STORED), ...sum, ...u32(0), ...sum], 2)).toThrow("LZ4 frame of another size");
    }
  });

  it("keeps the copies of a block in it when the frame says that each stands alone", () => {
    const alone = [...u32(0x184d2204), 0x60, 0x40, 0];
    expect(frame([...alone, ...packed(FIRST), ...packed(FIRST), ...u32(0)], 20)).toBe("abcabcabcdabcabcabcd");
    expect(() => frame([...alone, ...packed(FIRST), ...packed(SECOND), ...u32(0)], 15)).toThrow("Malformed LZ4 block");
  });

  it("refuses other data, a frame cut short, and one of another size", () => {
    expect(() => frame([1, 2, 3, 4, 5, 6, 7, 8])).toThrow("Not an LZ4 frame");
    expect(() => frame([...u32(0x184d2204), 0x41, 0x40, 0, ...u32(0)], 0)).toThrow("LZ4 frame not read");
    for (let length = 0; length < FRAME.length; length++) expect(() => frame(FRAME.slice(0, length))).toThrow(/LZ4/);
    for (const size of [0, TEXT.length - 1, TEXT.length + 1]) expect(() => frame(FRAME, size)).toThrow(/LZ4/);
  });
});
