/**
 * LZ4 decompression: block format (compressed save bodies) and frame format (files inside
 * Skyrim SE archives, BSA version 105).
 */

const FRAME_MAGIC = 0x184d2204;
const FLAG_CONTENT_SIZE = 0x08;
const FLAG_DICT_ID = 0x01;
const FLAG_BLOCK_CHECKSUM = 0x10;
const BLOCK_UNCOMPRESSED = 0x80000000;

/** Decodes one LZ4 block from `src[start, end)` into `dst` at `dstStart`; returns the end. */
export function decodeLz4Block(
  src: Uint8Array,
  dst: Uint8Array,
  start = 0,
  end = src.length,
  dstStart = 0,
): number {
  let s = start;
  let d = dstStart;
  const readLength = (base: number): number => {
    let length = base;
    if (base !== 15) return length;
    let byte: number;
    do {
      byte = src[s++];
      length += byte;
    } while (byte === 255);
    return length;
  };
  while (s < end) {
    const token = src[s++];
    const literals = readLength(token >> 4);
    if (d + literals > dst.length || s + literals > end) throw new Error("LZ4: corrupt block");
    dst.set(src.subarray(s, s + literals), d);
    s += literals;
    d += literals;
    if (s >= end) break;
    const distance = src[s] | (src[s + 1] << 8);
    s += 2;
    const length = readLength(token & 15) + 4;
    if (distance === 0 || distance > d || d + length > dst.length) throw new Error("LZ4: corrupt block");
    // Byte by byte: a match may overlap the bytes it produces.
    for (let i = 0; i < length; i++, d++) dst[d] = dst[d - distance];
  }
  return d;
}

export function decodeLz4Frame(src: Uint8Array, size: number): Uint8Array {
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  if (view.getUint32(0, true) !== FRAME_MAGIC) throw new Error("LZ4: frame header missing");
  const flags = src[4];
  let s = 6 + (flags & FLAG_CONTENT_SIZE ? 8 : 0) + (flags & FLAG_DICT_ID ? 4 : 0) + 1;
  const dst = new Uint8Array(size);
  let d = 0;
  for (;;) {
    const raw = view.getUint32(s, true);
    s += 4;
    if (raw === 0) break;
    const length = raw & ~BLOCK_UNCOMPRESSED;
    if (raw & BLOCK_UNCOMPRESSED) {
      dst.set(src.subarray(s, s + length), d);
      d += length;
    } else {
      d = decodeLz4Block(src, dst, s, s + length, d);
    }
    s += length + (flags & FLAG_BLOCK_CHECKSUM ? 4 : 0);
  }
  return dst.subarray(0, d);
}
