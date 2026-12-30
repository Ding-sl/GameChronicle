/**
 * Reader for the game's `.pak` archives, which are ordinary zip files (stored or deflated,
 * no encryption, no zip64). Only the parts asked for are read.
 */
import type { Io } from "../../io";

const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_SIZE = 22;
const ENTRY_SIZE = 46;
const LOCAL_SIZE = 30;
const MAX_COMMENT = 0xffff;
const STORED = 0;
const DEFLATED = 8;
const ENCRYPTED_FLAG = 1;
const ZIP64_MARK = 0xffffffff;
/** Room for the extra field of a local header, which may be longer than the directory's. */
const LOCAL_EXTRA_MARGIN = 1024;
/** Neighbouring files are read together: scripts of a same quest follow each other. */
const WINDOW_SIZE = 1024 * 1024;
const MAX_WINDOWS = 24;

interface ZipEntry {
  offset: number;
  packedSize: number;
  size: number;
  method: number;
}

const utf8 = new TextDecoder();
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function parseDirectory(bytes: Uint8Array, count: number): Map<string, ZipEntry> {
  const view = viewOf(bytes);
  const entries = new Map<string, ZipEntry>();
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== ENTRY_SIGNATURE) throw new Error("Zip directory not read");
    const nameLength = view.getUint16(at + 28, true);
    const name = utf8.decode(bytes.subarray(at + ENTRY_SIZE, at + ENTRY_SIZE + nameLength));
    const isEncrypted = (view.getUint16(at + 8, true) & ENCRYPTED_FLAG) !== 0;
    const entry = {
      method: isEncrypted ? -1 : view.getUint16(at + 10, true),
      packedSize: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true),
    };
    entries.set(name.replace(/\\/g, "/").toLowerCase(), entry);
    at += ENTRY_SIZE + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

export class ZipArchive {
  private readonly windows = new Map<number, Promise<Uint8Array>>();

  private constructor(
    private readonly io: Io,
    private readonly path: string,
    private readonly fileSize: number,
    private readonly entries: Map<string, ZipEntry>,
  ) {}

  /** `fileSize`: from the folder listing. */
  static async open(io: Io, path: string, fileSize: number): Promise<ZipArchive> {
    const tailSize = Math.min(fileSize, END_SIZE + MAX_COMMENT);
    const tail = await io.readBytes(path, tailSize, fileSize - tailSize);
    const view = viewOf(tail);
    let end = tail.length - END_SIZE;
    while (end >= 0 && view.getUint32(end, true) !== END_SIGNATURE) end--;
    if (end < 0) throw new Error("Not a zip archive");
    const directorySize = view.getUint32(end + 12, true);
    const directoryOffset = view.getUint32(end + 16, true);
    if (directoryOffset === ZIP64_MARK) throw new Error("Zip64 archives are not read");
    const directory = await io.readBytes(path, directorySize, directoryOffset);
    return new ZipArchive(io, path, fileSize, parseDirectory(directory, view.getUint16(end + 10, true)));
  }

  /** The files under this folder, in lower case. */
  list(folder: string): string[] {
    return [...this.entries.keys()].filter((name) => name.startsWith(folder.toLowerCase()));
  }

  /** A file of the archive, decompressed; null when the archive does not hold it. Paths use `/`, in any case. */
  async read(name: string): Promise<Uint8Array | null> {
    const entry = this.entries.get(name.toLowerCase());
    if (!entry) return null;
    if (entry.method !== STORED && entry.method !== DEFLATED) throw new Error(`Zip entry not read: ${name}`);
    const headerRoom = LOCAL_SIZE + name.length * 2 + LOCAL_EXTRA_MARGIN;
    const bytes = await this.bytes(entry.offset, headerRoom + entry.packedSize);
    const view = viewOf(bytes);
    if (view.getUint32(0, true) !== LOCAL_SIGNATURE) throw new Error(`Zip entry not found where expected: ${name}`);
    const start = LOCAL_SIZE + view.getUint16(26, true) + view.getUint16(28, true);
    const packed = bytes.subarray(start, start + entry.packedSize);
    const data = entry.method === STORED ? packed : await inflateRaw(packed);
    if (data.length !== entry.size) throw new Error(`Zip entry cut short: ${name}`);
    return data;
  }

  async readText(name: string): Promise<string | null> {
    const bytes = await this.read(name);
    return bytes && utf8.decode(bytes);
  }

  /** Drops the parts of the archive kept in memory. */
  release(): void {
    this.windows.clear();
  }

  private async bytes(offset: number, length: number): Promise<Uint8Array> {
    const end = Math.min(this.fileSize, offset + length);
    const first = Math.floor(offset / WINDOW_SIZE);
    const last = Math.floor((end - 1) / WINDOW_SIZE);
    if (last - first >= MAX_WINDOWS) return this.io.readBytes(this.path, end - offset, offset);
    const parts = [];
    for (let i = first; i <= last; i++) parts.push(await this.window(i));
    if (parts.length === 1) return parts[0].subarray(offset - first * WINDOW_SIZE, end - first * WINDOW_SIZE);
    const joined = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
    let at = 0;
    for (const part of parts) {
      joined.set(part, at);
      at += part.length;
    }
    return joined.subarray(offset - first * WINDOW_SIZE, end - first * WINDOW_SIZE);
  }

  private window(index: number): Promise<Uint8Array> {
    let window = this.windows.get(index);
    if (window) this.windows.delete(index); // put back last: the oldest used goes first
    else {
      const offset = index * WINDOW_SIZE;
      window = this.io.readBytes(this.path, Math.min(WINDOW_SIZE, this.fileSize - offset), offset);
      window.catch(() => this.windows.delete(index));
      if (this.windows.size >= MAX_WINDOWS) this.windows.delete(this.windows.keys().next().value!);
    }
    this.windows.set(index, window);
    return window;
  }
}
