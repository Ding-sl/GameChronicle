/**
 * Reader for Northlight archives (`.rmdtoc` table of contents + `.rmdblob` data), format
 * version 3 as shipped with CONTROL Resonant. See docs/control-resonant.md#archives.
 */
import { joinPath, type Io } from "../../io";
import { lz4Block } from "../lz4";

const MAGIC = "COTR";
const HEADER_SIZE = 88;
const CHUNK_INFO_SIZE = 16;
const BLOB_ENTRY_SIZE = 24;
const FOLDER_SIZE = 28;
const FILE_SIZE = 32;

/** One stored piece of a file: compressed with LZ4 or not. */
interface Chunk {
  blob: number;
  offset: number;
  size: number;
  storedSize: number;
  isCompressed: boolean;
}

export interface ArchiveFile {
  /** Full path inside the archive, with forward slashes. */
  path: string;
  size: number;
  chunks: Chunk[];
}

function readChunk(view: DataView, at: number): Chunk {
  const flags = view.getUint8(at);
  const offset = view.getUint32(at + 3, true) + view.getUint8(at + 7) * 0x1_0000_0000;
  const size = view.getInt32(at + 8, true);
  const storedSize = view.getInt32(at + 12, true);
  return { blob: view.getUint8(at + 1), offset, size, storedSize, isCompressed: flags !== 0 && storedSize !== 0 };
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

export class Archive {
  private constructor(
    private readonly io: Io,
    private readonly dir: string,
    private readonly blobs: string[],
    readonly files: ArchiveFile[],
  ) {}

  /** Opens `<dir>\<name>.rmdtoc`. */
  static async open(io: Io, dir: string, name: string): Promise<Archive> {
    const raw = await io.readBytes(joinPath(dir, `${name}.rmdtoc`));
    const header = viewOf(raw);
    if (new TextDecoder().decode(raw.subarray(0, 4)) !== MAGIC || raw.length < HEADER_SIZE) {
      throw new Error(`Not a Northlight archive: ${name}`);
    }
    const int = (i: number) => header.getInt32(4 + i * 4, true);
    // The tables are themselves stored as chunks inside the .rmdtoc.
    const parts: Uint8Array[] = [];
    for (let at = int(1); at < int(1) + int(2); at += CHUNK_INFO_SIZE) {
      const c = readChunk(header, at);
      const stored = raw.subarray(c.offset, c.offset + (c.isCompressed ? c.storedSize : c.size));
      parts.push(c.isCompressed ? lz4Block(stored, c.size) : stored);
    }
    const tables = concat(parts);
    const view = viewOf(tables);
    const [blobsAt, blobCount, foldersAt, folderCount, filesAt, fileCount, namesAt] = [3, 4, 5, 6, 7, 8, 9].map(int);
    const chunksAt = int(19);
    const decoder = new TextDecoder();
    const nameAt = (offset: number, length: number) =>
      decoder.decode(tables.subarray(namesAt + offset, namesAt + offset + length));

    const blobs: string[] = [];
    for (let i = 0; i < blobCount; i++) {
      const at = blobsAt + i * BLOB_ENTRY_SIZE;
      blobs.push(nameAt(view.getInt32(at, true), view.getInt32(at + 4, true)).replace(/^\.\.\/pc\//, ""));
    }
    const rawFiles: { name: string; size: number; chunks: Chunk[] }[] = [];
    for (let i = 0; i < fileCount; i++) {
      const at = filesAt + i * FILE_SIZE;
      const chunksOffset = view.getInt32(at, true);
      const chunksSize = view.getInt32(at + 4, true);
      const chunks: Chunk[] = [];
      for (let c = 0; c < chunksSize; c += CHUNK_INFO_SIZE) chunks.push(readChunk(view, chunksAt + chunksOffset + c));
      rawFiles.push({
        name: nameAt(view.getInt32(at + 12, true), view.getInt32(at + 16, true)),
        size: view.getInt32(at + 20, true),
        chunks,
      });
    }
    // Folders form a tree: each lists a range of subfolders and a range of files.
    const files: ArchiveFile[] = [];
    const walk = (index: number, prefix: string) => {
      const at = foldersAt + index * FOLDER_SIZE;
      const [firstFolder, folders, firstFile, fileTotal] = [4, 8, 12, 16].map((o) => view.getInt32(at + o, true));
      const folderName = nameAt(view.getInt32(at + 20, true), view.getInt32(at + 24, true));
      const path = index === 0 ? "" : `${prefix}${folderName}/`;
      for (let f = firstFile; f < firstFile + fileTotal; f++) files.push({ ...rawFiles[f], path: path + rawFiles[f].name });
      for (let c = firstFolder; c < firstFolder + folders; c++) walk(c, path);
    };
    if (folderCount > 0) walk(0, "");
    return new Archive(io, dir, blobs, files);
  }

  find(path: string): ArchiveFile | undefined {
    return this.files.find((f) => f.path === path);
  }

  /** The file's content, piece by piece (decompressed), in order. */
  async *chunks(file: ArchiveFile): AsyncGenerator<Uint8Array> {
    for (const c of file.chunks) {
      const stored = await this.io.readBytes(
        joinPath(this.dir, this.blobs[c.blob]),
        c.isCompressed ? c.storedSize : c.size,
        c.offset,
      );
      yield c.isCompressed ? lz4Block(stored, c.size) : stored;
    }
  }

  async read(file: ArchiveFile): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    for await (const part of this.chunks(file)) parts.push(part);
    return concat(parts);
  }
}

export function concat(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
