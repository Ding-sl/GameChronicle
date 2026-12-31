/**
 * Reader for Unreal Engine `.pak` archives (versions 11 and 12, index not encrypted). Only
 * the files asked for are read; Oodle blocks are decompressed by `Io.decompressOodle`. See
 * docs/unreal-engine.md.
 */
import { joinPath, type Io, type OodleBlock } from "../../io";
import { Reader } from "./gvas";

const MAGIC = 0x5a6f12e1;
/** Footer: GUID (16), encrypted index (1), magic, version, index offset and size, hash (20), 5 method names (32 each). */
const FOOTER_SIZE = 221;
const MAGIC_IN_FOOTER = 17;
const METHOD_NAMES = 5;
const METHOD_NAME_SIZE = 32;
const MIN_VERSION = 11;
/** In-data copy of an entry: offset, size, size, method (u32), hash (20). */
const ENTRY_HEADER = 48;
const HASH_SIZE = 20;

interface PakEntry {
  offset: number;
  size: number;
  method: number;
  isEncrypted: boolean;
  blockCount: number;
}

export interface PakIndex {
  path: string;
  /** Compression method names; an entry's method `n` is `methods[n - 1]`. */
  methods: string[];
  /** Encoded entries, by lower-case path (mount point removed). */
  entries: Map<string, PakEntry>;
}

const latin1 = new TextDecoder("latin1");
const toNumber = (value: bigint) => {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Pak offset too large");
  return Number(value);
};

/** The packed form of an entry in the index (bit fields, then 32- or 64-bit numbers). */
function decodeEntry(r: Reader): PakEntry {
  const bits = r.u32();
  if ((bits & 0x3f) === 0x3f) r.u32(); // explicit block size
  const offset = bits & (1 << 31) ? r.u32() : toNumber(r.u64());
  const uncompressed = bits & (1 << 30) ? r.u32() : toNumber(r.u64());
  const method = (bits >>> 23) & 0x3f;
  if (method !== 0) {
    if (bits & (1 << 29)) r.u32(); // compressed size: the blocks give it
    else r.u64();
  }
  return { offset, size: uncompressed, method, isEncrypted: ((bits >>> 22) & 1) === 1, blockCount: (bits >>> 6) & 0xffff };
}

/** `fileSize`: from the folder listing. `wanted`: lower-case paths to keep (others are skipped). */
export async function readPakIndex(io: Io, path: string, fileSize: number, wanted: (path: string) => boolean): Promise<PakIndex> {
  const footer = new Reader(await io.readBytes(path, FOOTER_SIZE, fileSize - FOOTER_SIZE), MAGIC_IN_FOOTER);
  if (footer.u32() !== MAGIC) throw new Error(`Not a pak, or a version this reader does not know: ${path}`);
  const version = footer.u32();
  if (version < MIN_VERSION) throw new Error(`Pak version ${version} not read: ${path}`);
  if (footer.bytes[16] !== 0) throw new Error(`Pak index is encrypted: ${path}`);
  const indexOffset = toNumber(footer.u64());
  const indexSize = toNumber(footer.u64());
  footer.take(HASH_SIZE);
  const methods: string[] = [];
  for (let i = 0; i < METHOD_NAMES; i++) methods.push(latin1.decode(footer.take(METHOD_NAME_SIZE)).replace(/\0.*$/s, ""));

  const index = new Reader(await io.readBytes(path, indexSize, indexOffset));
  index.fstring(); // mount point
  index.i32(); // entry count
  index.u64(); // path hash seed
  if (index.u32()) index.take(8 + 8 + HASH_SIZE); // path hash index
  if (!index.u32()) throw new Error(`Pak without a full directory index: ${path}`);
  const directoryOffset = toNumber(index.u64());
  const directorySize = toNumber(index.u64());
  index.take(HASH_SIZE);
  const encoded = index.take(index.i32());

  const directory = new Reader(await io.readBytes(path, directorySize, directoryOffset));
  const entries = new Map<string, PakEntry>();
  const folders = directory.i32();
  for (let d = 0; d < folders; d++) {
    const folder = directory.fstring().replace(/^\//, "");
    const files = directory.i32();
    for (let f = 0; f < files; f++) {
      const name = `${folder}${directory.fstring()}`.toLowerCase();
      const at = directory.i32();
      if (at >= 0 && wanted(name)) entries.set(name, decodeEntry(new Reader(encoded, at)));
    }
  }
  return { path, methods, entries };
}

/** A file of the archive, decompressed. Null when the archive does not hold it. */
export async function readPakFile(io: Io, pak: PakIndex, path: string): Promise<Uint8Array | null> {
  const entry = pak.entries.get(path.toLowerCase());
  if (!entry) return null;
  if (entry.isEncrypted) throw new Error(`Pak entry is encrypted: ${path}`);
  if (entry.method === 0) return io.readBytes(pak.path, entry.size, entry.offset + ENTRY_HEADER + 1 + 4);

  const method = pak.methods[entry.method - 1] ?? "";
  if (method.toLowerCase() !== "oodle") throw new Error(`Pak compression not read: ${method || entry.method}`);
  if (!io.decompressOodle) throw new Error("Oodle decompression is only available in the app");
  const headerSize = ENTRY_HEADER + 4 + entry.blockCount * 16 + 1 + 4;
  const header = new Reader(await io.readBytes(pak.path, headerSize, entry.offset), ENTRY_HEADER);
  const count = header.u32();
  if (count !== entry.blockCount) throw new Error(`Pak entry header does not match the index: ${path}`);
  const ranges: [number, number][] = [];
  for (let i = 0; i < count; i++) ranges.push([toNumber(header.u64()), toNumber(header.u64())]);
  header.u8(); // encrypted
  const blockSize = header.u32();
  if (ranges.length === 0) return new Uint8Array(0);

  // Block offsets are relative to the entry; the blocks follow one another.
  const first = ranges[0][0];
  const data = await io.readBytes(pak.path, ranges[ranges.length - 1][1] - first, entry.offset + first);
  const blocks: OodleBlock[] = [];
  let left = entry.size;
  for (const [start, end] of ranges) {
    const size = Math.min(blockSize, left);
    blocks.push({ data: data.subarray(start - first, end - first), size });
    left -= size;
  }
  if (left !== 0) throw new Error(`Pak blocks do not cover the file: ${path}`);
  return io.decompressOodle(blocks);
}

/** A file from the first archive of a folder that has it; `firstPak` is tried before the others. */
export async function readFromPaks(io: Io, dir: string, path: string, firstPak: string): Promise<Uint8Array | null> {
  const target = path.toLowerCase();
  const isFirst = (name: string) => Number(name.toLowerCase() === firstPak.toLowerCase());
  const paks = (await io.listDir(dir))
    .filter((e) => !e.isDir && e.name.toLowerCase().endsWith(".pak"))
    .sort((a, b) => isFirst(b.name) - isFirst(a.name));
  for (const pak of paks) {
    const index = await readPakIndex(io, joinPath(dir, pak.name), pak.size, (file) => file === target);
    const bytes = await readPakFile(io, index, target);
    if (bytes) return bytes;
  }
  return null;
}
