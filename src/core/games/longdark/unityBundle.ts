/**
 * Reader of a Unity asset bundle (UnityFS), limited to what the game's texts need: the first file
 * of an LZ4-compressed bundle, and the raw data of its objects of one class. See
 * docs/the-long-dark.md#texts.
 */
import { lz4Block } from "../lz4";

/** Unity's class of the objects made by a game's own scripts. */
export const MONO_BEHAVIOUR = 114;

const COMPRESSION_MASK = 0x3f;
const LIST_AT_END = 0x80;
const PADDING_AFTER_LIST = 0x200;
/** Of the serialized file; the layout of the lists changes between versions. */
const FILE_VERSION = 22;
const FILE_HEADER_SIZE = 48;
const TYPE_NODE_SIZE = 32;

const align = (offset: number, size: number) => Math.ceil(offset / size) * size;

/** Bounds are checked by `DataView`: a file cut short is an error. */
export class BinaryReader {
  private readonly view: DataView;

  constructor(
    readonly bytes: Uint8Array,
    public offset = 0,
    private readonly isLittleEndian = true,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private take(size: number): number {
    const at = this.offset;
    this.offset += size;
    return at;
  }

  byte = () => this.view.getUint8(this.take(1));
  uint16 = () => this.view.getUint16(this.take(2), this.isLittleEndian);
  int32 = () => this.view.getInt32(this.take(4), this.isLittleEndian);
  uint32 = () => this.view.getUint32(this.take(4), this.isLittleEndian);
  uint64 = () => Number(this.view.getBigUint64(this.take(8), this.isLittleEndian));

  skip(size: number): void {
    this.offset += size;
  }

  align(size: number): void {
    this.offset = align(this.offset, size);
  }

  slice(size: number): Uint8Array {
    const at = this.take(size);
    if (size < 0 || this.offset > this.bytes.length) throw new Error("Unity data cut short");
    return this.bytes.subarray(at, this.offset);
  }

  /** A text ended by a zero. */
  name(): string {
    const end = this.bytes.indexOf(0, this.offset);
    if (end < 0) throw new Error("Unity data cut short");
    return new TextDecoder().decode(this.slice(end + 1 - this.offset).subarray(0, -1));
  }

  /** A text of an object: its length, then its bytes, padded to 4. */
  text(): string {
    const text = new TextDecoder().decode(this.slice(this.int32()));
    this.align(4);
    return text;
  }
}

function decompress(data: Uint8Array, size: number, compression: number): Uint8Array {
  if (compression === 0) return data;
  if (compression === 2 || compression === 3) return lz4Block(data, size); // LZ4, LZ4HC
  throw new Error(`Unity bundle compressed in an unknown way: ${compression}`);
}

interface Block {
  start: number;
  size: number;
  data: Uint8Array;
  compression: number;
}

/** Reads ranges of the bundle's first file, decompressing only the blocks they are in. */
function openBundle(bundle: Uint8Array): (start: number, size: number) => Uint8Array {
  const header = new BinaryReader(bundle, 0, false);
  if (header.name() !== "UnityFS") throw new Error("Not a Unity bundle");
  const version = header.uint32();
  header.name();
  header.name();
  header.uint64(); // size of the bundle
  const listSize = header.uint32();
  const listFullSize = header.uint32();
  const flags = header.uint32();
  if (version >= 7) header.align(16);

  const isListAtEnd = (flags & LIST_AT_END) !== 0;
  const packedList = isListAtEnd ? bundle.subarray(bundle.length - listSize) : header.slice(listSize);
  if (flags & PADDING_AFTER_LIST) header.align(16);
  const list = new BinaryReader(decompress(packedList, listFullSize, flags & COMPRESSION_MASK), 16, false);
  const blocks: Block[] = [];
  let fullSize = 0;
  for (let count = list.uint32(); count > 0; count--) {
    const size = list.uint32();
    const packedSize = list.uint32();
    const compression = list.uint16() & COMPRESSION_MASK;
    blocks.push({ start: fullSize, size, data: header.slice(packedSize), compression });
    fullSize += size;
  }
  if (list.uint32() < 1) throw new Error("Unity bundle without a file");
  const fileStart = list.uint64();

  const opened = new Map<Block, Uint8Array>();
  return (start, size) => {
    const from = fileStart + start;
    const range = new Uint8Array(size);
    if (from + size > fullSize) throw new Error("Unity data cut short");
    for (const block of blocks) {
      if (block.start + block.size <= from || block.start >= from + size) continue;
      const data = opened.get(block) ?? decompress(block.data, block.size, block.compression);
      opened.set(block, data);
      const skipped = Math.max(0, from - block.start);
      range.set(data.subarray(skipped, from + size - block.start), block.start + skipped - from);
    }
    return range;
  };
}

/** Data of each object of a class, read when asked for. */
export function bundleObjects(bundle: Uint8Array, classId: number): { size: number; read(size?: number): Uint8Array }[] {
  const readRange = openBundle(bundle);
  const header = new BinaryReader(readRange(0, FILE_HEADER_SIZE), 8, false);
  const version = header.uint32();
  if (version !== FILE_VERSION) throw new Error(`Unity file of an unknown version: ${version}`);
  header.skip(8);
  const listsSize = header.uint32();
  header.uint64(); // size of the file
  const dataStart = header.uint64();

  // The lists keep the alignment they have in the file.
  const lists = new BinaryReader(readRange(0, FILE_HEADER_SIZE + listsSize), FILE_HEADER_SIZE);
  lists.name();
  lists.int32(); // platform
  const hasTypeTrees = lists.byte() !== 0;
  const classes: number[] = [];
  for (let count = lists.int32(); count > 0; count--) {
    const id = lists.int32();
    classes.push(id);
    lists.skip(3 + (id === MONO_BEHAVIOUR ? 32 : 16));
    if (!hasTypeTrees) continue;
    const nodes = lists.int32();
    const names = lists.int32();
    lists.skip(nodes * TYPE_NODE_SIZE + names);
    lists.skip(lists.int32() * 4);
  }
  const objects = [];
  for (let count = lists.int32(); count > 0; count--) {
    lists.align(4);
    lists.uint64(); // id
    const start = dataStart + lists.uint64();
    const size = lists.uint32();
    if (classes[lists.int32()] !== classId) continue;
    objects.push({ size, read: (length = size) => readRange(start, Math.min(length, size)) });
  }
  return objects;
}
