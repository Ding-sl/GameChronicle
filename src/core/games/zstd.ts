/**
 * Zstandard (RFC 8878), decoding only: frames without a dictionary, of known decompressed
 * size. The platform's DecompressionStream does not know the format everywhere.
 */
const MAGIC = 0xfd2fb528;
/** Frames of data of any kind, to pass over: the last four bits may be anything. */
const SKIPPABLE_MAGIC = 0x184d2a50;
const MAX_BLOCK = 128 * 1024;
const RAW_BLOCK = 0;
const RLE_BLOCK = 1;
const COMPRESSED_BLOCK = 2;
const RAW_LITERALS = 0;
const RLE_LITERALS = 1;
/** Compressed with the Huffman table of a block before. */
const TREELESS_LITERALS = 3;
const PREDEFINED_MODE = 0;
const RLE_MODE = 1;
const FSE_MODE = 2;
const MAX_WEIGHT_ACCURACY = 6;
const MAX_HUFFMAN_BITS = 11;
/** Highest code of the length tables below. */
const MAX_LITERALS_CODE = 35;
const MAX_MATCH_CODE = 52;
/** The format allows more, for windows larger than any size read here. */
const MAX_OFFSET_CODE = 30;

function check(isValid: boolean, what: string): asserts isValid {
  if (!isValid) throw new Error(`Malformed Zstandard data: ${what}`);
}

const highestBit = (value: number) => 31 - Math.clz32(value);

/** Little-endian fields, one after the other. */
class ByteReader {
  at = 0;
  constructor(readonly bytes: Uint8Array) {}

  take(length: number): Uint8Array {
    check(this.at + length <= this.bytes.length, "cut short");
    this.at += length;
    return this.bytes.subarray(this.at - length, this.at);
  }

  /** Up to 8 bytes; beyond 2^53 the value is not exact, and matches no size anyway. */
  number(length: number): number {
    return this.take(length).reduceRight((value, byte) => value * 256 + byte, 0);
  }

  rest(): Uint8Array {
    return this.take(this.bytes.length - this.at);
  }
}

/** Bits read from the end of the bytes to their start, after the 1 that marks the end. */
class BackwardBits {
  /** Bits left; below zero once more were read, as zeros, than there were. */
  left: number;

  constructor(private readonly bytes: Uint8Array) {
    const last = bytes[bytes.length - 1];
    check(last > 0, "bits without an end mark");
    this.left = (bytes.length - 1) * 8 + highestBit(last);
  }

  /** The next bits, without taking them; at most 17. */
  peek(count: number): number {
    const { bytes, left } = this;
    const from = left - count;
    if (from < 0) return left <= 0 ? 0 : this.bitsAt(0, left) << -from;
    const i = from >> 3;
    if (i + 2 >= bytes.length) return this.bitsAt(from, count);
    return ((bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16)) >> (from & 7)) & ((1 << count) - 1);
  }

  read(count: number): number {
    if (count > 16) return this.read(count - 16) * 0x10000 + this.read(16);
    const value = this.peek(count);
    this.left -= count;
    return value;
  }

  private bitsAt(from: number, count: number): number {
    const i = from >> 3;
    const byte = (k: number) => this.bytes[i + k] ?? 0;
    return ((byte(0) | (byte(1) << 8) | (byte(2) << 16)) >> (from & 7)) & ((1 << count) - 1);
  }
}

/** Finite state entropy: each state gives a symbol, and the bits to read for the next one. */
interface FseTable {
  accuracy: number;
  symbols: Uint8Array;
  bits: Uint8Array;
  base: Uint16Array;
}

/** `counts`: share of the table of each symbol; -1 for less than one. */
function fseTable(counts: number[], accuracy: number): FseTable {
  const size = 1 << accuracy;
  const table = { accuracy, symbols: new Uint8Array(size), bits: new Uint8Array(size), base: new Uint16Array(size) };
  let high = size;
  counts.forEach((count, symbol) => {
    if (count === -1) table.symbols[--high] = symbol;
  });
  const step = (size >> 1) + (size >> 3) + 3;
  let at = 0;
  counts.forEach((count, symbol) => {
    for (let k = 0; k < count; k++) {
      table.symbols[at] = symbol;
      do at = (at + step) & (size - 1);
      while (at >= high);
    }
  });
  const next = counts.map((count) => Math.abs(count));
  for (let state = 0; state < size; state++) {
    const n = next[table.symbols[state]]++;
    table.bits[state] = accuracy - highestBit(n);
    table.base[state] = (n << table.bits[state]) - size;
  }
  return table;
}

function readFseTable(reader: ByteReader, maxAccuracy: number, maxSymbol: number): FseTable {
  const { bytes } = reader;
  let bit = reader.at * 8;
  const read = (count: number) => {
    let value = 0;
    for (let k = 0; k < count; k++, bit++) {
      check(bit >> 3 < bytes.length, "cut short");
      value |= ((bytes[bit >> 3] >> (bit & 7)) & 1) << k;
    }
    return value;
  };
  const accuracy = read(4) + 5;
  check(accuracy <= maxAccuracy, "table too large");
  const counts: number[] = [];
  let left = 1 << accuracy;
  while (left > 0) {
    // The values that can no longer be reached make the smallest ones one bit shorter.
    const short = highestBit(left + 1);
    const spared = (1 << (short + 1)) - left - 2;
    let value = read(short);
    if (value >= spared) {
      value |= read(1) << short;
      if (value >= 1 << short) value -= spared;
    }
    const count = value - 1;
    counts.push(count);
    left -= Math.abs(count);
    if (count !== 0) continue;
    for (let zeros = 3; zeros === 3; ) {
      zeros = read(2);
      for (let k = 0; k < zeros; k++) counts.push(0);
    }
  }
  check(left === 0 && counts.length <= maxSymbol + 1, "bad table");
  reader.at = (bit + 7) >> 3;
  return fseTable(counts, accuracy);
}

/** Symbols by the next `maxBits` bits, and how many of these bits each one takes. */
interface HuffmanTable {
  maxBits: number;
  symbols: Uint8Array;
  bits: Uint8Array;
}

function readWeights(reader: ByteReader): number[] {
  const header = reader.number(1);
  if (header >= 128) {
    const count = header - 127;
    return [...reader.take((count + 1) >> 1)].flatMap((byte) => [byte >> 4, byte & 15]).slice(0, count);
  }
  const packed = new ByteReader(reader.take(header));
  const table = readFseTable(packed, MAX_WEIGHT_ACCURACY, MAX_HUFFMAN_BITS + 1);
  const bits = new BackwardBits(packed.rest());
  const weights: number[] = [];
  // Two states take turns, until there are no bits left to move one of them.
  let state = bits.read(table.accuracy);
  let other = bits.read(table.accuracy);
  check(bits.left >= 0, "cut short");
  while (bits.left >= 0) {
    check(weights.length < 255, "too many symbols");
    weights.push(table.symbols[state]);
    const next = table.base[state] + bits.read(table.bits[state]);
    state = other;
    other = next;
  }
  weights.push(table.symbols[state]);
  return weights;
}

function readHuffmanTable(reader: ByteReader): HuffmanTable {
  const weights = readWeights(reader);
  const shareOf = (weight: number) => (weight > 0 ? 1 << (weight - 1) : 0);
  check(weights.every((weight) => weight <= MAX_HUFFMAN_BITS), "bad Huffman table");
  const total = weights.reduce((sum, weight) => sum + shareOf(weight), 0);
  check(total > 0, "bad Huffman table");
  const maxBits = highestBit(total) + 1;
  // The last symbol fills what the others leave, which must be a power of two.
  const rest = (1 << maxBits) - total;
  check(maxBits <= MAX_HUFFMAN_BITS && (rest & (rest - 1)) === 0, "bad Huffman table");
  weights.push(highestBit(rest) + 1);
  const table = { maxBits, symbols: new Uint8Array(1 << maxBits), bits: new Uint8Array(1 << maxBits) };
  let at = 0;
  for (let weight = 1; weight <= maxBits; weight++) {
    weights.forEach((own, symbol) => {
      if (own !== weight) return;
      const end = at + shareOf(weight);
      table.symbols.fill(symbol, at, end);
      table.bits.fill(maxBits + 1 - weight, at, end);
      at = end;
    });
  }
  return table;
}

function decodeHuffman(src: Uint8Array, table: HuffmanTable, dst: Uint8Array): void {
  const bits = new BackwardBits(src);
  const { maxBits, symbols, bits: lengths } = table;
  for (let i = 0; i < dst.length; i++) {
    const code = bits.peek(maxBits);
    dst[i] = symbols[code];
    bits.left -= lengths[code];
  }
  check(bits.left === 0, "literals not read to their end");
}

/** The three tables of a block's sequences, in the order they are written. */
interface CodeTables {
  literals: FseTable;
  offsets: FseTable;
  matches: FseTable;
}

/** `1*4 2`: 1, 1, 1, 1, 2. */
const repeated = (text: string) =>
  text.split(" ").flatMap((item) => {
    const [value, times = 1] = item.split("*").map(Number);
    return new Array<number>(times).fill(value);
  });

const PREDEFINED: CodeTables = {
  literals: fseTable(repeated("4 3 2*11 1*3 2*9 3 2 1*5 -1*4"), 6),
  offsets: fseTable(repeated("1*6 2*3 1*15 -1*5"), 5),
  matches: fseTable(repeated("1 4 3 2*6 1*37 -1*7"), 6),
};

/** The least value of each code, from the number of bits that follow it. */
function baselines(extraBits: number[], first: number): number[] {
  let next = first;
  return extraBits.map((bits) => {
    const base = next;
    next += 2 ** bits;
    return base;
  });
}

const LITERALS_BITS = repeated("0*16 1*4 2*2 3*2 4 6 7 8 9 10 11 12 13 14 15 16");
const LITERALS_BASE = baselines(LITERALS_BITS, 0);
const MATCH_BITS = repeated("0*32 1*4 2*2 3*2 4*2 5 7 8 9 10 11 12 13 14 15 16");
const MATCH_BASE = baselines(MATCH_BITS, 3);

/** What a frame's blocks hand to the next one. */
interface FrameState {
  huffman?: HuffmanTable;
  tables?: CodeTables;
  /** The last three distances. */
  distances: [number, number, number];
}

function readLiterals(reader: ByteReader, state: FrameState): Uint8Array {
  const first = reader.bytes[reader.at];
  const kind = first & 3;
  const format = (first >> 2) & 3;
  if (kind === RAW_LITERALS || kind === RLE_LITERALS) {
    const headerSize = format === 1 ? 2 : format === 3 ? 3 : 1;
    const size = reader.number(headerSize) >> (headerSize === 1 ? 3 : 4);
    check(size <= MAX_BLOCK, "too many literals");
    return kind === RAW_LITERALS ? reader.take(size) : new Uint8Array(size).fill(reader.number(1));
  }
  const sizeBits = [10, 10, 14, 18][format];
  const header = reader.number([3, 3, 4, 5][format]);
  const size = Math.floor(header / 16) % 2 ** sizeBits;
  const packedSize = Math.floor(header / 2 ** (4 + sizeBits));
  check(size <= MAX_BLOCK, "too many literals");
  const packed = new ByteReader(reader.take(packedSize));
  if (kind !== TREELESS_LITERALS) state.huffman = readHuffmanTable(packed);
  const { huffman } = state;
  check(huffman !== undefined, "literals without a table");
  const literals = new Uint8Array(size);
  if (format === 0) {
    decodeHuffman(packed.rest(), huffman, literals);
    return literals;
  }
  // Four streams of the same length, but the last; the sizes of three are given first.
  const sizes = [packed.number(2), packed.number(2), packed.number(2)];
  const part = (size + 3) >> 2;
  check(part * 3 <= size, "bad literals");
  sizes.forEach((length, i) => decodeHuffman(packed.take(length), huffman, literals.subarray(part * i, part * (i + 1))));
  decodeHuffman(packed.rest(), huffman, literals.subarray(part * 3));
  return literals;
}

function readCodeTables(reader: ByteReader, previous: CodeTables | undefined): CodeTables {
  const modes = reader.number(1);
  check((modes & 3) === 0, "unknown sequences");
  const read = (name: keyof CodeTables, shift: number, maxAccuracy: number, maxSymbol: number): FseTable => {
    const mode = (modes >> shift) & 3;
    if (mode === PREDEFINED_MODE) return PREDEFINED[name];
    if (mode === FSE_MODE) return readFseTable(reader, maxAccuracy, maxSymbol);
    if (mode === RLE_MODE) {
      const symbol = reader.number(1);
      check(symbol <= maxSymbol, "unknown code");
      return fseTable([...new Array<number>(symbol).fill(0), 1], 0);
    }
    check(previous !== undefined, "sequences without a table");
    return previous[name];
  };
  const literals = read("literals", 6, 9, MAX_LITERALS_CODE);
  const offsets = read("offsets", 4, 8, MAX_OFFSET_CODE);
  return { literals, offsets, matches: read("matches", 2, 9, MAX_MATCH_CODE) };
}

function readSequenceCount(reader: ByteReader): number {
  const first = reader.number(1);
  if (first < 128) return first;
  if (first < 255) return (first - 128) * 256 + reader.number(1);
  return reader.number(2) + 0x7f00;
}

/** The distance of a match; `last`, the three before it, are brought up to date. */
function distanceOf(value: number, literals: number, last: FrameState["distances"]): number {
  const [first, second, third] = last;
  const update = (distance: number, ...others: [number, number]) => {
    last.splice(0, 3, distance, ...others);
    return distance;
  };
  if (value > 3) return update(value - 3, first, second);
  // One of the last three; right after another match, it cannot be the same: they count from the next one.
  const index = value + (literals === 0 ? 1 : 0);
  if (index === 1) return first;
  if (index === 2) return update(second, first, third);
  return update(index === 3 ? third : first - 1, first, second);
}

/**
 * Decodes a compressed block into `dst` from `at`, and returns where it ends. `frameStart`:
 * how far back its copies may go.
 */
function decodeBlock(src: Uint8Array, dst: Uint8Array, at: number, frameStart: number, state: FrameState): number {
  const reader = new ByteReader(src);
  check(src.length > 0, "empty block");
  const literals = readLiterals(reader, state);
  const count = readSequenceCount(reader);
  let used = 0;
  let end = at;
  const copyLiterals = (length: number) => {
    check(used + length <= literals.length && end + length <= dst.length, "too many literals");
    // Mostly a few bytes, for which a view costs more than the copy.
    if (length > 32) dst.set(literals.subarray(used, used + length), end);
    else for (let k = 0; k < length; k++) dst[end + k] = literals[used + k];
    used += length;
    end += length;
  };
  if (count > 0) {
    const tables = (state.tables = readCodeTables(reader, state.tables));
    const bits = new BackwardBits(reader.rest());
    let literalsState = bits.read(tables.literals.accuracy);
    let offsetState = bits.read(tables.offsets.accuracy);
    let matchState = bits.read(tables.matches.accuracy);
    for (let n = 0; n < count; n++) {
      const offsetCode = tables.offsets.symbols[offsetState];
      const matchCode = tables.matches.symbols[matchState];
      const literalsCode = tables.literals.symbols[literalsState];
      const offset = 2 ** offsetCode + bits.read(offsetCode);
      const length = MATCH_BASE[matchCode] + bits.read(MATCH_BITS[matchCode]);
      const literalsLength = LITERALS_BASE[literalsCode] + bits.read(LITERALS_BITS[literalsCode]);
      if (n + 1 < count) {
        literalsState = tables.literals.base[literalsState] + bits.read(tables.literals.bits[literalsState]);
        matchState = tables.matches.base[matchState] + bits.read(tables.matches.bits[matchState]);
        offsetState = tables.offsets.base[offsetState] + bits.read(tables.offsets.bits[offsetState]);
      }
      check(bits.left >= 0, "sequences cut short");
      copyLiterals(literalsLength);
      const distance = distanceOf(offset, literalsLength, state.distances);
      check(distance > 0 && distance <= end - frameStart, "copy from nowhere");
      check(end + length <= dst.length, "longer than expected");
      if (distance >= length && length > 32) dst.copyWithin(end, end - distance, end - distance + length);
      else for (let k = end; k < end + length; k++) dst[k] = dst[k - distance];
      end += length;
    }
    check(bits.left === 0, "sequences not read to their end");
  } else check(reader.at === src.length, "bytes after the literals");
  copyLiterals(literals.length - used);
  check(end - at <= MAX_BLOCK, "block too long");
  return end;
}

/** Decodes a frame into `dst` from `start`, and returns where it ends. */
function decodeFrame(reader: ByteReader, dst: Uint8Array, start: number): number {
  const magic = reader.number(4);
  if (magic - (magic % 16) === SKIPPABLE_MAGIC) {
    reader.take(reader.number(4));
    return start;
  }
  check(magic === MAGIC, "not a frame");
  const flags = reader.number(1);
  const isSingleSegment = (flags & 0x20) !== 0;
  const hasChecksum = (flags & 0x04) !== 0;
  check((flags & 0x08) === 0, "unknown frame");
  if (!isSingleSegment) reader.take(1); // the window: all that was decoded is at hand anyway
  check(reader.number([0, 1, 2, 4][flags & 3]) === 0, "a dictionary is needed");
  const sizeLength = [isSingleSegment ? 1 : 0, 2, 4, 8][flags >> 6];
  const contentSize = reader.number(sizeLength) + (sizeLength === 2 ? 256 : 0);
  const state: FrameState = { distances: [1, 4, 8] };
  let end = start;
  for (let isLast = false; !isLast; ) {
    const header = reader.number(3);
    isLast = (header & 1) === 1;
    const kind = (header >> 1) & 3;
    const size = header >> 3;
    check(size <= MAX_BLOCK, "block too long");
    if (kind === COMPRESSED_BLOCK) {
      end = decodeBlock(reader.take(size), dst, end, start, state);
      continue;
    }
    check(kind === RAW_BLOCK || kind === RLE_BLOCK, "unknown block");
    check(end + size <= dst.length, "longer than expected");
    if (kind === RAW_BLOCK) dst.set(reader.take(size), end);
    else dst.fill(reader.number(1), end, end + size);
    end += size;
  }
  check(sizeLength === 0 || contentSize === end - start, "not of the size it gives");
  if (hasChecksum) check(reader.number(4) === xxHash64(dst.subarray(start, end)), "wrong checksum");
  return end;
}

/** Decodes Zstandard frames, which follow each other, of known decompressed size. */
export function zstdDecompress(src: Uint8Array, size: number): Uint8Array {
  const reader = new ByteReader(src);
  const dst = new Uint8Array(size);
  let end = 0;
  do end = decodeFrame(reader, dst, end);
  while (reader.at < src.length);
  if (end !== size) throw new Error(`Zstandard data decoded to ${end} bytes, expected ${size}`);
  return dst;
}

const PRIME_1 = 0x9e3779b185ebca87n;
const PRIME_2 = 0xc2b2ae3d27d4eb4fn;
const PRIME_3 = 0x165667b19e3779f9n;
const PRIME_4 = 0x85ebca77c2b2ae63n;
const PRIME_5 = 0x27d4eb2f165667c5n;
const u64 = (value: bigint) => BigInt.asUintN(64, value);
const rotate = (value: bigint, bits: bigint) => u64((value << bits) | (value >> (64n - bits)));
const mixRound = (lane: bigint, word: bigint) => u64(rotate(u64(lane + word * PRIME_2), 31n) * PRIME_1);

/** The low 32 bits of XXH64, seed 0: a frame's checksum. */
function xxHash64(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (at: number) => view.getBigUint64(at, true);
  let at = 0;
  let hash = PRIME_5;
  if (bytes.length >= 32) {
    const lanes = [u64(PRIME_1 + PRIME_2), PRIME_2, 0n, u64(-PRIME_1)];
    for (; at + 32 <= bytes.length; at += 32) {
      for (let i = 0; i < 4; i++) lanes[i] = mixRound(lanes[i], word(at + i * 8));
    }
    hash = u64([1n, 7n, 12n, 18n].reduce((sum, bits, i) => sum + rotate(lanes[i], bits), 0n));
    for (const lane of lanes) hash = u64((hash ^ mixRound(0n, lane)) * PRIME_1 + PRIME_4);
  }
  hash = u64(hash + BigInt(bytes.length));
  for (; at + 8 <= bytes.length; at += 8) hash = u64(rotate(hash ^ mixRound(0n, word(at)), 27n) * PRIME_1 + PRIME_4);
  if (at + 4 <= bytes.length) {
    hash = u64(rotate(hash ^ u64(BigInt(view.getUint32(at, true)) * PRIME_1), 23n) * PRIME_2 + PRIME_3);
    at += 4;
  }
  for (; at < bytes.length; at++) hash = u64(rotate(hash ^ u64(BigInt(bytes[at]) * PRIME_5), 11n) * PRIME_1);
  hash = u64((hash ^ (hash >> 33n)) * PRIME_2);
  hash = u64((hash ^ (hash >> 29n)) * PRIME_3);
  return Number((hash ^ (hash >> 32n)) & 0xffffffffn);
}
