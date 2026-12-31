import * as zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { zstdDecompress } from "../src/core/games/zstd";

const { ZSTD_c_checksumFlag, ZSTD_c_compressionLevel, ZSTD_c_contentSizeFlag } = zlib.constants;
const pack = (data: Uint8Array, params: Record<number, number> = {}) =>
  new Uint8Array(zlib.zstdCompressSync(data, { params }));
const utf8 = (text: string) => new TextEncoder().encode(text);

/** The same bytes each time, which look random. */
function noise(length: number, values = 256): Uint8Array {
  let seed = 1;
  return Uint8Array.from({ length }, () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % values;
  });
}

const WORDS = ["Brynja", "opens", "the", "door", "of", "the", "old", "mill", "and", "meets", "nobody", "\n"];
const story = (words: number) => utf8([...noise(words)].map((n) => WORDS[n % WORDS.length]).join(" "));

const SAMPLES: [string, Uint8Array][] = [
  ["nothing", new Uint8Array(0)],
  ["one byte", Uint8Array.of(7)],
  ["a short text", utf8("Brynja opens the door.")],
  ["one byte repeated", new Uint8Array(300_000).fill(7)],
  ["bytes that do not compress", noise(200_000)],
  ["few different values", noise(300_000, 5)],
  ["a text", story(3_000)],
  ["a text of several blocks", story(200_000)],
  ["short copies from far away", Uint8Array.from([...noise(150_000), ...story(500), ...noise(150_000)])],
  ["rows of numbers", new Uint8Array(Uint32Array.from({ length: 60_000 }, (_, i) => i * 3).buffer)],
];

describe("zstdDecompress", () => {
  it.each(SAMPLES)("decodes %s, at every level", (_name, data) => {
    for (const level of [-5, 1, 3, 9, 19, 22]) {
      const packed = pack(data, { [ZSTD_c_compressionLevel]: level, [ZSTD_c_checksumFlag]: level % 2 });
      expect(Buffer.compare(zstdDecompress(packed, data.length), data)).toBe(0);
    }
  });

  it("decodes a frame that does not give its size, and frames that follow each other", () => {
    const [first, second] = [story(2_000), noise(500, 3)];
    const packed = Buffer.concat([pack(first, { [ZSTD_c_contentSizeFlag]: 0 }), pack(second)]);
    expect(Buffer.compare(zstdDecompress(packed, first.length + second.length), Buffer.concat([first, second]))).toBe(0);
  });

  it("passes over the frames that hold something else", () => {
    const data = story(500);
    const other = (magic: number, length: number) => Uint8Array.of(magic, 0x2a, 0x4d, 0x18, length, 0, 0, 0, 1, 2, 3);
    const around = Buffer.concat([other(0x50, 3), pack(data), other(0x5f, 3), pack(data)]);
    expect(Buffer.compare(zstdDecompress(around, 2 * data.length), Buffer.concat([data, data]))).toBe(0);
    expect(() => zstdDecompress(Buffer.concat([pack(data), other(0x50, 4)]), data.length)).toThrow(/Zstandard.*cut short/);
    expect(() => zstdDecompress(other(0x60, 3), 0)).toThrow(/Zstandard.*not a frame/);
  });

  it("refuses another size than the one expected", () => {
    const data = story(2_000);
    for (const size of [0, data.length - 1, data.length + 1]) {
      expect(() => zstdDecompress(pack(data), size)).toThrow(/Zstandard/);
    }
    expect(() => zstdDecompress(pack(new Uint8Array(1_000_000)), 1_000)).toThrow(/Zstandard/);
  });

  it("refuses what is not Zstandard, or is cut short", () => {
    expect(() => zstdDecompress(new Uint8Array(0), 0)).toThrow(/Zstandard/);
    expect(() => zstdDecompress(story(10), 10)).toThrow(/Zstandard/);
    const data = story(500);
    const packed = pack(data);
    for (let length = 0; length < packed.length; length++) {
      expect(() => zstdDecompress(packed.subarray(0, length), data.length)).toThrow(/Zstandard/);
    }
  });

  it("refuses damaged data, or finds it unchanged", () => {
    const data = story(500);
    const packed = pack(data, { [ZSTD_c_checksumFlag]: 1 });
    for (let i = 0; i < packed.length; i++) {
      for (const bit of [1, 16, 128]) {
        const damaged = packed.slice();
        damaged[i] ^= bit;
        let decoded: Uint8Array;
        try {
          decoded = zstdDecompress(damaged, data.length);
        } catch (error) {
          expect(String(error)).toMatch(/Zstandard/);
          continue;
        }
        expect(Buffer.compare(decoded, data)).toBe(0);
      }
    }
  });

  it("never answers with another size when there is no checksum to tell", () => {
    const data = story(300);
    const packed = pack(data);
    for (let i = 0; i < packed.length; i++) {
      const damaged = packed.slice();
      damaged[i] ^= 0x55;
      try {
        expect(zstdDecompress(damaged, data.length)).toHaveLength(data.length);
      } catch (error) {
        expect(String(error)).toMatch(/Zstandard/);
      }
    }
  });
});
