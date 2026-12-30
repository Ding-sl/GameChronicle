/**
 * Reader for Unreal Engine IoStore archives (`.utoc` index, `.ucas` data), not encrypted.
 * Only the files asked for are read; Oodle blocks are decompressed by `Io.decompressOodle`.
 * See docs/unreal-engine.md.
 */
import type { Io, OodleBlock } from "../../io";
import { Reader } from "./gvas";

const MAGIC = "-==--==--==--==-";
/** Positions in the header. */
const AT_HEADER_SIZE = 20;
const AT_PARTITION_COUNT = 52;
const AT_FLAGS = 80;
const AT_HASH_SEEDS = 84;
const AT_NO_HASH_COUNT = 96;
const FLAG_ENCRYPTED = 0x02;
const FLAG_SIGNED = 0x04;
const CHUNK_ID_SIZE = 12;
const OFFSET_SIZE = 10;
const BLOCK_SIZE = 12;
const NONE = 0xffffffff;
/** Blocks this close are read in one go, the bytes between them for nothing. */
const MAX_GAP = 128 << 10;
const MAX_READ = 8 << 20;
const READS_AT_ONCE = 8;
/** What one call decompresses at most: the app refuses more than 256 MB. */
const MAX_DECOMPRESSED = 64 << 20;

interface Block {
  offset: number;
  compressedSize: number;
  size: number;
  /** 0: stored as is; else a number in the list of methods, from 1. */
  method: number;
}

export interface IoStore {
  ucasPath: string;
  blockSize: number;
  methods: string[];
  /** Offset and size, in the decompressed data, of each file kept. */
  files: Map<string, { offset: number; size: number }>;
  block(index: number): Block;
}

const latin1 = new TextDecoder("latin1");

/** Paths of the directory index, by the file's number. */
function readDirectory(bytes: Uint8Array, wanted: (path: string) => boolean): Map<string, number> {
  const r = new Reader(bytes);
  const root = r.fstring().replace(/^(\.\.\/)+/, "");
  const table = (width: number) => {
    const count = r.count();
    const at = r.pos;
    r.take(count * width * 4);
    return (row: number, column: number) => new Reader(bytes, at + (row * width + column) * 4).u32();
  };
  const folder = table(4); // name, first child, next sibling, first file
  const file = table(3); // name, next file, number
  const names: string[] = [];
  const count = r.count();
  for (let i = 0; i < count; i++) names.push(r.fstring());

  const found = new Map<string, number>();
  const pending: [number, string][] = [[0, root]];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [row, parent] = next;
    const name = folder(row, 0);
    const path = name === NONE ? parent : `${parent}${names[name]}/`;
    if (folder(row, 1) !== NONE) pending.push([folder(row, 1), path]);
    if (folder(row, 2) !== NONE) pending.push([folder(row, 2), parent]);
    for (let f = folder(row, 3); f !== NONE; f = file(f, 1)) {
      const filePath = `${path}${names[file(f, 0)]}`;
      if (wanted(filePath)) found.set(filePath, file(f, 2));
    }
  }
  return found;
}

/** `path`: of the `.utoc`. `wanted`: the files to keep, by their path in the archive. */
export async function openIoStore(io: Io, path: string, wanted: (path: string) => boolean): Promise<IoStore> {
  const bytes = await io.readBytes(path);
  if (latin1.decode(bytes.subarray(0, MAGIC.length)) !== MAGIC) throw new Error(`Not an IoStore index: ${path}`);
  const header = new Reader(bytes, AT_HEADER_SIZE);
  const headerSize = header.u32();
  const fileCount = header.u32();
  const blockCount = header.u32();
  if (header.u32() !== BLOCK_SIZE) throw new Error(`IoStore blocks of an unknown form: ${path}`);
  const methodCount = header.u32();
  const methodSize = header.u32();
  const blockSize = header.u32();
  const directorySize = header.u32();
  const flags = new Reader(bytes, AT_FLAGS).u8();
  if (flags & FLAG_ENCRYPTED) throw new Error(`IoStore archive is encrypted: ${path}`);
  if (flags & FLAG_SIGNED) throw new Error(`Signed IoStore archive not read: ${path}`);
  if (new Reader(bytes, AT_PARTITION_COUNT).u32() > 1) throw new Error(`IoStore archive in several files not read: ${path}`);

  const offsetsAt = headerSize + fileCount * CHUNK_ID_SIZE;
  const hashes = new Reader(bytes, AT_HASH_SEEDS).u32() + new Reader(bytes, AT_NO_HASH_COUNT).u32();
  const blocksAt = offsetsAt + fileCount * OFFSET_SIZE + hashes * 4;
  const methodsAt = blocksAt + blockCount * BLOCK_SIZE;
  const directoryAt = methodsAt + methodCount * methodSize;
  const methods: string[] = [];
  for (let i = 0; i < methodCount; i++) {
    methods.push(latin1.decode(bytes.subarray(methodsAt + i * methodSize, methodsAt + (i + 1) * methodSize)).replace(/\0.*$/s, ""));
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Offsets are 5 bytes, the highest first; those of blocks, the lowest first.
  const bigEndian40 = (at: number) => view.getUint8(at) * 2 ** 32 + view.getUint32(at + 1);
  const files: IoStore["files"] = new Map();
  if (directorySize > 0) {
    for (const [name, number] of readDirectory(bytes.subarray(directoryAt, directoryAt + directorySize), wanted)) {
      if (number >= fileCount) throw new Error(`IoStore file ${number} missing: ${path}`);
      const at = offsetsAt + number * OFFSET_SIZE;
      files.set(name, { offset: bigEndian40(at), size: bigEndian40(at + 5) });
    }
  }
  return {
    ucasPath: path.replace(/\.utoc$/i, ".ucas"),
    blockSize,
    methods,
    files,
    block(index) {
      if (index >= blockCount) throw new Error(`IoStore block ${index} missing: ${path}`);
      const at = blocksAt + index * BLOCK_SIZE;
      const uint24 = (p: number) => view.getUint16(p, true) + view.getUint8(p + 2) * 2 ** 16;
      return {
        offset: view.getUint32(at, true) + view.getUint8(at + 4) * 2 ** 32,
        compressedSize: uint24(at + 5),
        size: uint24(at + 8),
        method: view.getUint8(at + 11),
      };
    },
  };
}

interface Run {
  start: number;
  end: number;
  blocks: number[];
}

/** Groups blocks that are close to each other, to read them together. */
function readingRuns(store: IoStore, indexes: number[]): Run[] {
  const runs: Run[] = [];
  const blocks = indexes.map((index) => ({ index, ...store.block(index) })).sort((a, b) => a.offset - b.offset);
  for (const { index, offset, compressedSize } of blocks) {
    const end = offset + compressedSize;
    const run = runs[runs.length - 1];
    if (run && offset - run.end <= MAX_GAP && end - run.start <= MAX_READ) {
      run.end = Math.max(run.end, end);
      run.blocks.push(index);
    } else {
      runs.push({ start: offset, end, blocks: [index] });
    }
  }
  return runs;
}

/** The blocks' data, decompressed. */
async function readBlocks(io: Io, store: IoStore, indexes: number[]): Promise<Map<number, Uint8Array>> {
  const stored = new Map<number, Uint8Array>();
  const runs = readingRuns(store, indexes);
  for (let i = 0; i < runs.length; i += READS_AT_ONCE) {
    await Promise.all(
      runs.slice(i, i + READS_AT_ONCE).map(async ({ start, end, blocks }) => {
        const data = await io.readBytes(store.ucasPath, end - start, start);
        if (data.length < end - start) throw new Error(`IoStore data cut short: ${store.ucasPath}`);
        for (const index of blocks) {
          const { offset, compressedSize } = store.block(index);
          stored.set(index, data.slice(offset - start, offset - start + compressedSize));
        }
      }),
    );
  }

  const read = new Map<number, Uint8Array>();
  let batch: number[] = [];
  let batchSize = 0;
  const decompressBatch = async () => {
    if (batch.length === 0) return;
    if (!io.decompressOodle) throw new Error("Oodle decompression is only available in the app");
    const blocks: OodleBlock[] = batch.map((index) => ({ data: stored.get(index)!, size: store.block(index).size }));
    const data = await io.decompressOodle(blocks);
    let at = 0;
    batch.forEach((index, i) => {
      read.set(index, data.subarray(at, at + blocks[i].size));
      at += blocks[i].size;
    });
    batch = [];
    batchSize = 0;
  };
  for (const index of indexes) {
    const { method, size } = store.block(index);
    if (method === 0) {
      read.set(index, stored.get(index)!);
      continue;
    }
    const name = store.methods[method - 1] ?? "";
    if (name.toLowerCase() !== "oodle") throw new Error(`IoStore compression not read: ${name || method}`);
    if (batchSize + size > MAX_DECOMPRESSED) await decompressBatch();
    batch.push(index);
    batchSize += size;
  }
  await decompressBatch();
  return read;
}

/** The files kept by `openIoStore`, decompressed: all of them, or those of these paths. */
export async function readIoStoreFiles(io: Io, store: IoStore, paths: Iterable<string> = store.files.keys()): Promise<Map<string, Uint8Array>> {
  const files = [...new Set(paths)].map((path) => {
    const file = store.files.get(path);
    if (!file) throw new Error(`IoStore file missing: ${path}`);
    return { path, ...file };
  });
  const blocksOf = ({ offset, size }: { offset: number; size: number }) => {
    const first = Math.floor(offset / store.blockSize);
    const last = Math.floor((offset + Math.max(size, 1) - 1) / store.blockSize);
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  };
  const needed = [...new Set(files.flatMap(blocksOf))].sort((a, b) => a - b);
  const blocks = await readBlocks(io, store, needed);
  const contents = new Map<string, Uint8Array>();
  for (const file of files) {
    const content = new Uint8Array(file.size);
    for (const index of blocksOf(file)) {
      const from = index * store.blockSize - file.offset;
      const data = blocks.get(index)!;
      const part = data.subarray(Math.max(0, -from), Math.max(0, Math.min(data.length, file.size - from)));
      content.set(part, Math.max(0, from));
    }
    contents.set(file.path, content);
  }
  return contents;
}
