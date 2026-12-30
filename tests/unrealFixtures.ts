/** Made-up Unreal Engine files, written in the engine's formats (see docs/unreal-engine.md). */
import type { OodleBlock } from "../src/core/io";

export class Writer {
  private readonly parts: Uint8Array[] = [];
  get size(): number {
    return this.parts.reduce((sum, p) => sum + p.length, 0);
  }
  bytes(data: Uint8Array): this {
    this.parts.push(data);
    return this;
  }
  u8(value: number): this {
    return this.bytes(Uint8Array.of(value));
  }
  i32(value: number): this {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, value, true);
    return this.bytes(b);
  }
  u32(value: number): this {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, value >>> 0, true);
    return this.bytes(b);
  }
  u64(value: number): this {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, BigInt(value), true);
    return this.bytes(b);
  }
  zeros(n: number): this {
    return this.bytes(new Uint8Array(n));
  }
  /** FString: ASCII when it can, else UTF-16 (negative length); both with a terminator. */
  fstring(text: string): this {
    if (text === "") return this.i32(0);
    if (/^[\x20-\x7e]*$/.test(text)) return this.i32(text.length + 1).bytes(new TextEncoder().encode(`${text}\0`));
    const units = new Uint8Array((text.length + 1) * 2);
    const view = new DataView(units.buffer);
    for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), true);
    return this.i32(-(text.length + 1)).bytes(units);
  }
  done(): Uint8Array {
    const out = new Uint8Array(this.size);
    let at = 0;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

export type TypeName = [string, ...TypeName[]];

function writeType(w: Writer, [name, ...params]: TypeName) {
  w.fstring(name).i32(params.length);
  for (const p of params) writeType(w, p);
}

/** One tagged property with its already-serialized value. */
export function tag(name: string, type: TypeName, value: Uint8Array): Uint8Array {
  const w = new Writer().fstring(name);
  writeType(w, type);
  return w.i32(value.length).u8(0).bytes(value).done();
}

/** A property holding a struct in the engine's own binary form (flag 0x08). */
export function binaryStruct(name: string, struct: string, value: Uint8Array): Uint8Array {
  const w = new Writer().fstring(name);
  writeType(w, ["StructProperty", [struct]]);
  return w.i32(value.length).u8(0x08).bytes(value).done();
}

export const props = (...tags: Uint8Array[]) => {
  const w = new Writer();
  for (const t of tags) w.bytes(t);
  return w.fstring("None").done();
};
export const int = (name: string, value: number) => tag(name, ["IntProperty"], new Writer().i32(value).done());
export const structs = (name: string, struct: string, items: Uint8Array[]) => {
  const w = new Writer().i32(items.length);
  for (const item of items) w.bytes(item);
  return tag(name, ["ArrayProperty", ["StructProperty", [struct]]], w.done());
};

/** A GVAS save of this class, holding these already-serialized properties and what follows them. */
export function gvasFile(className: string, body: Uint8Array): Uint8Array {
  return new Writer()
    .bytes(new TextEncoder().encode("GVAS"))
    .i32(3)
    .i32(522)
    .i32(1018)
    .zeros(6)
    .u32(0)
    .fstring("++test")
    .i32(3)
    .i32(1)
    .zeros(20)
    .fstring(className)
    .u8(0)
    .bytes(body)
    .done();
}

/** A `.locres` (version 3) with these texts, by namespace then key. */
export function locresFile(texts: Record<string, Record<string, string>>): Uint8Array {
  const strings: string[] = [];
  const index = (s: string) => {
    const i = strings.indexOf(s);
    return i >= 0 ? i : strings.push(s) - 1;
  };
  const body = new Writer().u32(Object.keys(texts).length);
  let entries = 0;
  for (const [namespace, keys] of Object.entries(texts)) {
    body.u32(0).fstring(namespace).u32(Object.keys(keys).length);
    for (const [key, text] of Object.entries(keys)) {
      body.u32(0).fstring(key).u32(0).i32(index(text));
      entries++;
    }
  }
  const table = new Writer().i32(strings.length);
  for (const s of strings) table.fstring(s).u32(1);
  const head = new Writer()
    .bytes(Uint8Array.from("0e147475674a03fc4a15909dc3377f1b".match(/../g)!.map((h) => parseInt(h, 16))))
    .u8(3);
  const bodyBytes = body.done();
  const stringsAt = head.size + 8 + 4 + bodyBytes.length;
  return head.u64(stringsAt).u32(entries).bytes(bodyBytes).bytes(table.done()).done();
}

export interface PakFixtureFile {
  path: string;
  data: Uint8Array;
  /** Stored as "Oodle" blocks of this size (the test's decompressor copies them). */
  oodleBlockSize?: number;
}

/** A version 12 `.pak` holding these files (paths under the mount point `../../../`). */
export function pakFile(files: PakFixtureFile[]): Uint8Array {
  const data = new Writer();
  const encoded = new Writer();
  const directory = new Map<string, [string, number][]>();
  for (const file of files) {
    const offset = data.size;
    const blockSize = file.oodleBlockSize;
    const blocks: Uint8Array[] = [];
    if (blockSize) for (let at = 0; at < file.data.length; at += blockSize) blocks.push(file.data.subarray(at, at + blockSize));
    const method = blockSize ? 1 : 0;
    // In-data copy of the entry, then the data.
    data.u64(0).u64(file.data.length).u64(file.data.length).u32(method).zeros(20);
    if (blockSize) {
      const headerSize = 48 + 4 + blocks.length * 16 + 1 + 4;
      data.u32(blocks.length);
      let at = headerSize;
      for (const block of blocks) {
        data.u64(at).u64(at + block.length);
        at += block.length;
      }
    }
    data.u8(0).u32(blockSize ?? 0);
    for (const block of blockSize ? blocks : [file.data]) data.bytes(block);

    const at = encoded.size;
    const bits = (1 << 31) | (1 << 30) | (1 << 29) | (method << 23) | (blocks.length << 6) | (blockSize ? 0x3f : 0);
    encoded.u32(bits);
    if (blockSize) encoded.u32(blockSize);
    encoded.u32(offset).u32(file.data.length);
    if (method) encoded.u32(file.data.length);
    const slash = file.path.lastIndexOf("/") + 1;
    const folder = file.path.slice(0, slash);
    directory.set(folder, [...(directory.get(folder) ?? []), [file.path.slice(slash), at]]);
  }

  const fdi = new Writer().i32(directory.size);
  for (const [folder, names] of directory) {
    fdi.fstring(folder).i32(names.length);
    for (const [name, at] of names) fdi.fstring(name).i32(at);
  }
  const fdiBytes = fdi.done();
  const encodedBytes = encoded.done();
  const fdiOffset = data.size;
  data.bytes(fdiBytes);
  const indexOffset = data.size;
  const index = new Writer()
    .fstring("../../../")
    .i32(files.length)
    .u64(0)
    .u32(0)
    .u32(1)
    .u64(fdiOffset)
    .u64(fdiBytes.length)
    .zeros(20)
    .i32(encodedBytes.length)
    .bytes(encodedBytes)
    .i32(0)
    .done();
  data.bytes(index);
  const name = new Uint8Array(32);
  name.set(new TextEncoder().encode("Oodle"));
  return data
    .zeros(16)
    .u8(0)
    .u32(0x5a6f12e1)
    .u32(12)
    .u64(indexOffset)
    .u64(index.length)
    .zeros(20)
    .bytes(name)
    .zeros(32 * 4)
    .done();
}

/** A decompressor standing in for Oodle: the fixtures' blocks are stored as they are. */
export async function copyBlocks(blocks: OodleBlock[]): Promise<Uint8Array> {
  const out = new Uint8Array(blocks.reduce((sum, b) => sum + b.size, 0));
  let at = 0;
  for (const block of blocks) {
    if (block.data.length !== block.size) throw new Error(`Block of ${block.data.length} bytes, ${block.size} expected`);
    out.set(block.data, at);
    at += block.size;
  }
  return out;
}
