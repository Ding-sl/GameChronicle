/** Size a frame's block has when it is stored as it is. */
const STORED_BLOCK = 0x80000000;
const FRAME_MAGIC = 0x184d2204;
/** Up to this length, copying byte by byte is faster than asking the engine to: most runs are short. */
const SHORT_RUN = 32;
/** Version 1 of the frame format, in the top two bits of its flags. */
const FRAME_VERSION = 1;
/** Each block stands alone: its copies stay in it. */
const FLAG_INDEPENDENT = 0x20;
const FLAG_BLOCK_CHECKSUM = 0x10;
const FLAG_CONTENT_SIZE = 0x08;
const FLAG_CONTENT_CHECKSUM = 0x04;
const FLAG_DICTIONARY = 0x01;

/**
 * Decodes a block into `dst`, at `from`, and returns where it ends. Its copies may go back
 * to the beginning of `dst`: the blocks of a frame may go on from one to the next.
 */
function decodeBlock(src: Uint8Array, dst: Uint8Array, from: number): number {
  let i = 0;
  let o = from;
  const check = (isValid: boolean) => {
    if (!isValid) throw new Error(`Malformed LZ4 block at ${i}`);
  };
  /** A length of 15 goes on in the next bytes. */
  const readLength = (start: number) => {
    let length = start;
    if (start !== 15) return length;
    let b;
    do {
      check(i < src.length);
      b = src[i++];
      length += b;
    } while (b === 255);
    return length;
  };
  while (i < src.length) {
    const token = src[i++];
    const literals = readLength(token >> 4);
    check(i + literals <= src.length && o + literals <= dst.length);
    if (literals <= SHORT_RUN) {
      for (let k = 0; k < literals; k++) dst[o++] = src[i++];
    } else {
      dst.set(src.subarray(i, i + literals), o);
      i += literals;
      o += literals;
    }
    if (i >= src.length) break; // the last sequence has literals only
    check(i + 2 <= src.length);
    const distance = src[i] | (src[i + 1] << 8);
    i += 2;
    const length = readLength(token & 15) + 4;
    check(distance > 0 && distance <= o && o + length <= dst.length);
    let back = o - distance;
    if (length <= SHORT_RUN || distance < length) {
      // Byte by byte, so that an overlapping match repeats.
      for (let k = 0; k < length; k++) dst[o++] = dst[back++];
    } else {
      dst.copyWithin(o, back, back + length);
      o += length;
    }
  }
  return o;
}

/** Decodes one raw LZ4 block (no frame header) of known decompressed size. */
export function lz4Block(src: Uint8Array, size: number): Uint8Array {
  const dst = new Uint8Array(size);
  const end = decodeBlock(src, dst, 0);
  if (end !== size) throw new Error(`LZ4 block decoded to ${end} bytes, expected ${size}`);
  return dst;
}

/**
 * Decodes one LZ4 frame, of known decompressed size: a header, then blocks up to an empty one.
 * Its checksums, optional, must be there but are not checked.
 */
export function lz4Frame(src: Uint8Array, size: number): Uint8Array {
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const dst = new Uint8Array(size);
  let i = 0;
  const take = (length: number) => {
    if (i + length > src.length) throw new Error("LZ4 frame cut short");
    i += length;
    return i - length;
  };
  if (view.getUint32(take(4), true) !== FRAME_MAGIC) throw new Error("Not an LZ4 frame");
  const flags = src[take(1)];
  if (flags >> 6 !== FRAME_VERSION || flags & FLAG_DICTIONARY) throw new Error("LZ4 frame not read");
  take(1); // largest block
  if (flags & FLAG_CONTENT_SIZE && view.getBigUint64(take(8), true) !== BigInt(size)) {
    throw new Error(`LZ4 frame of another size than the ${size} bytes expected`);
  }
  take(1); // header checksum
  let end = 0;
  for (;;) {
    const header = view.getUint32(take(4), true);
    if (header === 0) break;
    const length = header % STORED_BLOCK;
    const start = take(length);
    const block = src.subarray(start, start + length);
    if (header < STORED_BLOCK) {
      end = flags & FLAG_INDEPENDENT ? end + decodeBlock(block, dst.subarray(end), 0) : decodeBlock(block, dst, end);
    } else {
      if (end + length > size) throw new Error("LZ4 frame longer than expected");
      dst.set(block, end);
      end += length;
    }
    if (flags & FLAG_BLOCK_CHECKSUM) take(4);
  }
  if (flags & FLAG_CONTENT_CHECKSUM) take(4);
  if (end !== size) throw new Error(`LZ4 frame decoded to ${end} bytes, expected ${size}`);
  return dst;
}
