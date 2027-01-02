/**
 * General BA2 archives (`BTDX`, type `GNRL`), which hold the localized texts. Header: magic,
 * u32 version, type, u32 file count, u64 offset of the names; versions 2 and 3 add 8 bytes, and
 * version 3 four more. Each file takes 36 bytes: offset at 16 (u64), packed size at 24 (0 when
 * stored as is), size at 28. The names, each after a u16 length, end the archive.
 */
import type { Io } from "../../io";
import { inflate } from "../zlib";

const HEADER_SIZE = 24;
const EXTRA_HEADER_SIZE: Record<number, number> = { 1: 0, 2: 8, 3: 12 };
const ENTRY_SIZE = 36;

interface ArchivedFile {
  offset: number;
  packedSize: number;
  size: number;
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

async function readExactly(io: Io, path: string, size: number, offset: number): Promise<Uint8Array> {
  const bytes = await io.readBytes(path, size, offset);
  if (bytes.length < size) throw new Error("Archive cut short");
  return bytes;
}

export class Ba2Archive {
  private constructor(
    private readonly io: Io,
    private readonly path: string,
    /** By path in the archive, lower case, with slashes. */
    private readonly files: Map<string, ArchivedFile>,
  ) {}

  static async open(io: Io, path: string): Promise<Ba2Archive> {
    const header = await readExactly(io, path, HEADER_SIZE, 0);
    const view = viewOf(header);
    const text = (at: number) => String.fromCharCode(...header.subarray(at, at + 4));
    const extra = EXTRA_HEADER_SIZE[view.getUint32(4, true)];
    if (text(0) !== "BTDX" || text(8) !== "GNRL" || extra === undefined) throw new Error("Archive not understood");
    const count = view.getUint32(12, true);
    const entries = viewOf(await readExactly(io, path, count * ENTRY_SIZE, HEADER_SIZE + extra));
    const names = await io.readBytes(path, undefined, Number(view.getBigUint64(16, true)));
    const namesView = viewOf(names);
    const files = new Map<string, ArchivedFile>();
    let at = 0;
    for (let i = 0; i < count; i++) {
      const length = namesView.getUint16(at, true);
      if (at + 2 + length > names.length) throw new Error("Archive cut short");
      const name = new TextDecoder().decode(names.subarray(at + 2, at + 2 + length));
      at += 2 + length;
      const entry = i * ENTRY_SIZE;
      files.set(name.toLowerCase().replace(/\\/g, "/"), {
        offset: Number(entries.getBigUint64(entry + 16, true)),
        packedSize: entries.getUint32(entry + 24, true),
        size: entries.getUint32(entry + 28, true),
      });
    }
    return new Ba2Archive(io, path, files);
  }

  /** Null when the archive has no such file; `name` in lower case, with slashes. */
  async read(name: string): Promise<Uint8Array | null> {
    const file = this.files.get(name);
    if (!file) return null;
    const stored = await readExactly(this.io, this.path, file.packedSize || file.size, file.offset);
    const bytes = file.packedSize ? await inflate(stored) : stored;
    if (bytes.length !== file.size) throw new Error("Damaged archive: a file has another size than expected");
    return bytes;
  }
}
