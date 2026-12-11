/**
 * Reader for the Legendary Edition's packages (`.pcc`): finds the few objects the module
 * needs and reads only the parts of the file that hold them. Packages weigh up to 45 MB
 * and are cut into chunks of about 1 MB, each made of Oodle blocks; a chunk is read and
 * decompressed when something in it is asked for. See docs/mass-effect.md.
 */
import type { Io, OodleBlock } from "../../io";
import { Cursor } from "./cursor";
import type { GameNumber } from "./saveFile";

const MAGIC = 0x9e2a83c1;
/** Enough for the header and the chunk table of the largest packages. */
const HEADER_SIZE = 16 * 1024;
const COMPRESSION_OODLE = 0x400;
/** Mass Effect 3: a flag that adds a field to the header. */
const FLAG_COOKED = 0x8;
/** Properties whose value is followed by something their size does not count. */
const EXTRA_SIZE: Record<string, number> = { StructProperty: 8, BoolProperty: 1, ByteProperty: 8 };

interface Chunk {
  offset: number;
  size: number;
  storedOffset: number;
  storedSize: number;
}

interface PackageExport {
  className: string;
  name: string;
  offset: number;
  size: number;
}

export interface Package {
  exports: PackageExport[];
  /** What follows an object's properties: its own binary format. */
  binary(object: PackageExport): Promise<Uint8Array>;
}

/** Decompressed bytes at an offset of the package as it is in memory. */
type ReadRange = (offset: number, size: number) => Promise<Uint8Array>;

async function readChunk(io: Io, path: string, chunk: Chunk): Promise<Uint8Array> {
  const stored = await io.readBytes(path, chunk.storedSize, chunk.storedOffset);
  const c = new Cursor(stored);
  if (c.u32() !== MAGIC) throw new Error(`Mass Effect package: chunk expected in ${path}`);
  const blockSize = c.u32();
  c.u32(); // stored size
  const size = c.u32();
  if (blockSize === 0 || size !== chunk.size) throw new Error(`Mass Effect package: chunk sizes differ in ${path}`);
  const sizes = Array.from({ length: Math.ceil(size / blockSize) }, () => ({ stored: c.u32(), size: c.u32() }));
  const blocks: OodleBlock[] = sizes.map((block) => {
    const at = c.skip(block.stored);
    return { data: stored.subarray(at, at + block.stored), size: block.size };
  });
  if (!io.decompressOodle) throw new Error("Oodle decompression is only available in the app");
  return io.decompressOodle(blocks);
}

function chunkReader(io: Io, path: string, chunks: Chunk[]): ReadRange {
  if (chunks.length === 0) return (offset, size) => io.readBytes(path, size, offset);
  const loaded = new Map<Chunk, Promise<Uint8Array>>();
  return async (offset, size) => {
    const out = new Uint8Array(size);
    let filled = 0;
    for (const chunk of chunks) {
      const from = Math.max(offset, chunk.offset);
      const to = Math.min(offset + size, chunk.offset + chunk.size);
      if (from >= to) continue;
      let data = loaded.get(chunk);
      if (!data) {
        data = readChunk(io, path, chunk);
        loaded.set(chunk, data);
      }
      out.set((await data).subarray(from - chunk.offset, to - chunk.offset), from - offset);
      filled += to - from;
    }
    if (filled !== size) throw new Error(`Mass Effect package: ${path} has no data at ${offset}`);
    return out;
  };
}

/** The end of an object's properties: what follows is its own binary format. */
function propertiesEnd(bytes: Uint8Array, names: string[]): number {
  const c = new Cursor(bytes, 4);
  for (;;) {
    const name = names[c.i32()];
    c.i32();
    if (name === undefined) throw new Error("Mass Effect package: property expected");
    if (name === "None") return c.pos;
    const type = names[c.i32()] ?? "";
    c.i32();
    const size = c.i32();
    c.i32(); // array index
    c.skip(size + (EXTRA_SIZE[type] ?? 0));
  }
}

export async function openPackage(io: Io, path: string, game: GameNumber): Promise<Package> {
  const header = new Cursor(await io.readBytes(path, HEADER_SIZE));
  if (header.u32() !== MAGIC) throw new Error(`Not a Mass Effect package: ${path}`);
  header.skip(4 + 4); // versions, header size
  header.string(); // folder name
  const flags = header.u32();
  if (game === 3 && (flags & FLAG_COOKED) !== 0) header.i32();
  const nameCount = header.i32();
  const nameOffset = header.i32();
  const exportCount = header.i32();
  const exportOffset = header.i32();
  const importCount = header.i32();
  const importOffset = header.i32();
  const dependsOffset = header.i32();
  header.skip(16 + 16); // other tables, package id
  header.skip(header.count() * 12); // generations
  header.skip(16); // engine and cooker versions
  const compression = header.u32();
  const chunks = header.list((): Chunk => ({
    offset: header.i32(),
    size: header.i32(),
    storedOffset: header.i32(),
    storedSize: header.i32(),
  }));
  if (chunks.length > 0 && compression !== COMPRESSION_OODLE) {
    throw new Error(`Mass Effect package: compression ${compression} not read in ${path}`);
  }
  const read = chunkReader(io, path, chunks);

  // Names, imports, exports, then the dependencies: the three tables follow one another.
  if (!(nameOffset <= importOffset && importOffset <= exportOffset && exportOffset <= dependsOffset)) {
    throw new Error(`Mass Effect package: unexpected tables in ${path}`);
  }
  const tables = new Cursor(await read(nameOffset, dependsOffset - nameOffset));
  const names: string[] = [];
  for (let i = 0; i < nameCount; i++) names.push(tables.string());
  const readName = () => {
    const name = names[tables.i32()] ?? "";
    const number = tables.i32();
    return number > 0 ? `${name}_${number - 1}` : name;
  };

  tables.pos = importOffset - nameOffset;
  const imports: string[] = [];
  for (let i = 0; i < importCount; i++) {
    tables.skip(8 + 8 + 4); // package, class, outer
    imports.push(readName());
  }

  tables.pos = exportOffset - nameOffset;
  const found: (Omit<PackageExport, "className"> & { classIndex: number })[] = [];
  for (let i = 0; i < exportCount; i++) {
    const classIndex = tables.i32();
    tables.skip(4 + 4); // parent class, outer
    const name = readName();
    tables.skip(4 + 8); // archetype, flags
    const size = tables.i32();
    const offset = tables.i32();
    tables.i32(); // flags
    tables.skip(tables.count() * 4); // generation counts
    tables.skip(16 + 4); // id, flags
    found.push({ classIndex, name, offset, size });
  }
  const className = (index: number) => (index < 0 ? imports[-index - 1] : index > 0 ? found[index - 1]?.name : "Class") ?? "";

  return {
    exports: found.map(({ classIndex, ...object }) => ({ className: className(classIndex), ...object })),
    async binary(object) {
      const bytes = await read(object.offset, object.size);
      return bytes.subarray(propertiesEnd(bytes, names));
    },
  };
}
