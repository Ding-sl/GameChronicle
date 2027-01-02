/**
 * Reader for Larian's packages (LSPK version 18): the game's `.pak` archives and its saves
 * (`.lsv`). Only the parts asked for are read. See docs/baldurs-gate-3.md#packages.
 */
import type { Io } from "../../io";
import { lz4Block } from "../lz4";
import { inflate } from "../zlib";
import { zstdDecompress } from "../zstd";

const SIGNATURE = 0x4b50534c; // "LSPK"
const VERSION = 18;
const HEADER_SIZE = 40;
const PART_COUNT_AT = 38;
/** Before the list: how many files, and its packed size. */
const LIST_HEADER_SIZE = 8;
const ENTRY_SIZE = 272;
const NAME_SIZE = 256;
/** All the files in one compressed block: no package read here is made this way. */
const SOLID_FLAG = 4;
const METHOD_MASK = 15;
/** An LZ4 block cannot shrink its content more than that. */
const MAX_LZ4_RATIO = 255;

interface PackageEntry {
  offset: number;
  part: number;
  method: number;
  packedSize: number;
  size: number;
}

const utf8 = new TextDecoder();
export const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

async function unpack(bytes: Uint8Array, method: number, size: number): Promise<Uint8Array> {
  switch (method) {
    case 0:
      return bytes;
    case 1:
      return inflate(bytes);
    case 2:
      return lz4Block(bytes, size);
    case 3:
      return zstdDecompress(bytes, size);
    default:
      throw new Error(`Unknown compression ${method} in a package`);
  }
}

/** A name, up to its first zero. */
function textAt(bytes: Uint8Array, at: number, maxLength: number): string {
  const field = bytes.subarray(at, at + maxLength);
  const end = field.indexOf(0);
  return utf8.decode(end < 0 ? field : field.subarray(0, end));
}

function parseList(bytes: Uint8Array, count: number): Map<string, PackageEntry> {
  const view = viewOf(bytes);
  const entries = new Map<string, PackageEntry>();
  for (let at = 0; at < count * ENTRY_SIZE; at += ENTRY_SIZE) {
    const offset = view.getUint32(at + NAME_SIZE, true) + view.getUint16(at + NAME_SIZE + 4, true) * 2 ** 32;
    entries.set(textAt(bytes, at, NAME_SIZE), {
      offset,
      part: bytes[at + NAME_SIZE + 6],
      method: bytes[at + NAME_SIZE + 7] & METHOD_MASK,
      packedSize: view.getUint32(at + NAME_SIZE + 8, true),
      size: view.getUint32(at + NAME_SIZE + 12, true),
    });
  }
  return entries;
}

async function readExactly(io: Pick<Io, "readBytes">, path: string, length: number, offset: number): Promise<Uint8Array> {
  const bytes = await io.readBytes(path, length, offset);
  if (bytes.length !== length) throw new Error("Package cut short");
  return bytes;
}

/** The start of a package, which changes with what it holds; shorter for a file cut short. */
export const readHeader = (io: Pick<Io, "readBytes">, path: string) => io.readBytes(path, HEADER_SIZE);

/** The file of a part: `Big.pak`, then `Big_1.pak`… It holds the files' bytes and nothing else. */
export const partPath = (path: string, part: number) => (part === 0 ? path : path.replace(/(?=\.[^.\\/]*$)/, `_${part}`));

export class LarianPackage {
  private constructor(
    private readonly io: Pick<Io, "readBytes">,
    private readonly path: string,
    private readonly header: Uint8Array,
    private readonly entries: Map<string, PackageEntry>,
  ) {}

  static async open(io: Pick<Io, "readBytes">, path: string): Promise<LarianPackage> {
    const header = await readExactly(io, path, HEADER_SIZE, 0);
    const view = viewOf(header);
    if (view.getUint32(0, true) !== SIGNATURE) throw new Error("Not a Larian package");
    const version = view.getUint32(4, true);
    if (version !== VERSION) throw new Error(`Package version ${version} is not read`);
    if (header[20] & SOLID_FLAG) throw new Error("Solid packages are not read");
    const list = await readExactly(io, path, view.getUint32(16, true), Number(view.getBigUint64(8, true)));
    const count = viewOf(list).getUint32(0, true);
    const packed = list.subarray(LIST_HEADER_SIZE, LIST_HEADER_SIZE + viewOf(list).getUint32(4, true));
    if (count * ENTRY_SIZE > packed.length * MAX_LZ4_RATIO) throw new Error("Malformed list of a package");
    return new LarianPackage(io, path, header, parseList(lz4Block(packed, count * ENTRY_SIZE), count));
  }

  /** The higher one wins when several archives of the game hold the same file. */
  get priority(): number {
    return this.header[21];
  }

  /** How many files make the package: the others are `<package>_1`, `<package>_2`… */
  get partCount(): number {
    return viewOf(this.header).getUint16(PART_COUNT_AT, true);
  }

  get names(): string[] {
    return [...this.entries.keys()];
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** A file of the package, decompressed; it must be there. */
  async read(name: string): Promise<Uint8Array> {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`Missing in the package: ${name}`);
    const packed = await readExactly(this.io, partPath(this.path, entry.part), entry.packedSize, entry.offset);
    const bytes = await unpack(packed, entry.method, entry.size);
    if (entry.method !== 0 && bytes.length !== entry.size) throw new Error(`Cut short in the package: ${name}`);
    return bytes;
  }

  async readText(name: string): Promise<string> {
    return utf8.decode(await this.read(name));
  }
}
