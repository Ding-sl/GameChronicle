/**
 * Localized texts: .strings tables and the BSA archives that hold them.
 *
 * .strings: u32 count, u32 data size, count x (u32 id, u32 offset into data), then the
 * data, null-terminated strings (the .dlstrings and .ilstrings variants, not needed for
 * names, prefix each with a u32 length).
 *
 * BSA (versions 104 and 105): 36-byte header ("BSA\0", u32 version, u32 header size,
 * u32 archive flags, u32 folder count, u32 file count, u32 folder names length, u32 file
 * names length, u16 file flags, u16 padding); folder records (16 bytes, 24 in 105: u64
 * hash, u32 file count, ..., offset); per folder a bzstring name then its file records
 * (u64 hash, u32 size, u32 offset); then the file names block (zstrings).
 */
import type { Io } from "../../io";
import { inflate } from "../zlib";
import { decodeLz4Frame } from "./compression";
import { decodeText } from "./saveFile";

const BSA_HEADER_SIZE = 36;
const BSA_SSE_VERSION = 105;
const ARCHIVE_DIR_NAMES = 0x1;
const ARCHIVE_FILE_NAMES = 0x2;
const ARCHIVE_COMPRESSED = 0x4;
const ARCHIVE_EMBED_NAMES = 0x100;
const SIZE_COMPRESSION_TOGGLE = 0x40000000;
const SIZE_MASK = 0x3fffffff;

export function parseStrings(bytes: Uint8Array): Map<number, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(0, true);
  const dataStart = 8 + count * 8;
  const out = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const id = view.getUint32(8 + i * 8, true);
    const start = dataStart + view.getUint32(12 + i * 8, true);
    const end = bytes.indexOf(0, start);
    out.set(id, decodeText(bytes.subarray(start, end < 0 ? bytes.length : end)));
  }
  return out;
}

export interface BsaEntry {
  /** Lower-case "folder\file" path. */
  path: string;
  size: number;
  offset: number;
  isCompressed: boolean;
}

export interface BsaDirectory {
  version: number;
  flags: number;
  entries: Map<string, BsaEntry>;
}

/** Bytes to read from the start of an archive to get its whole directory. */
export function bsaDirectorySize(header: Uint8Array): number {
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const version = view.getUint32(4, true);
  const folders = view.getUint32(16, true);
  const files = view.getUint32(20, true);
  const folderNames = view.getUint32(24, true);
  const fileNames = view.getUint32(28, true);
  const folderRecord = version === BSA_SSE_VERSION ? 24 : 16;
  return BSA_HEADER_SIZE + folders * folderRecord + folders + folderNames + files * 16 + fileNames;
}

export function parseBsaDirectory(bytes: Uint8Array): BsaDirectory {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (decodeText(bytes.subarray(0, 3)) !== "BSA") throw new Error("invalid BSA archive");
  const version = view.getUint32(4, true);
  const flags = view.getUint32(12, true);
  const folders = view.getUint32(16, true);
  const folderRecord = version === BSA_SSE_VERSION ? 24 : 16;
  const counts: number[] = [];
  let p = BSA_HEADER_SIZE;
  for (let i = 0; i < folders; i++, p += folderRecord) counts.push(view.getUint32(p + 8, true));

  const records: { folder: string; size: number; offset: number }[] = [];
  for (const count of counts) {
    let folder = "";
    if (flags & ARCHIVE_DIR_NAMES) {
      const length = bytes[p]; // includes the trailing null
      folder = decodeText(bytes.subarray(p + 1, p + length));
      p += 1 + length;
    }
    for (let i = 0; i < count; i++, p += 16) {
      records.push({ folder, size: view.getUint32(p + 8, true), offset: view.getUint32(p + 12, true) });
    }
  }
  const entries = new Map<string, BsaEntry>();
  if (!(flags & ARCHIVE_FILE_NAMES)) return { version, flags, entries };
  for (const record of records) {
    const end = bytes.indexOf(0, p);
    const path = `${record.folder}\\${decodeText(bytes.subarray(p, end))}`.toLowerCase();
    p = end + 1;
    entries.set(path, {
      path,
      size: record.size & SIZE_MASK,
      offset: record.offset,
      isCompressed: Boolean(flags & ARCHIVE_COMPRESSED) !== Boolean(record.size & SIZE_COMPRESSION_TOGGLE),
    });
  }
  return { version, flags, entries };
}

/** Reads one file of an archive; `null` when the archive does not contain it. */
export async function readBsaFile(io: Io, archive: string, path: string): Promise<Uint8Array | null> {
  const header = await io.readBytes(archive, BSA_HEADER_SIZE);
  const directory = parseBsaDirectory(await io.readBytes(archive, bsaDirectorySize(header)));
  const entry = directory.entries.get(path.toLowerCase());
  if (!entry) return null;
  let data = await io.readBytes(archive, entry.size, entry.offset);
  if (directory.flags & ARCHIVE_EMBED_NAMES) data = data.subarray(1 + data[0]);
  if (!entry.isCompressed) return data;
  const size = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true);
  return directory.version === BSA_SSE_VERSION ? decodeLz4Frame(data.subarray(4), size) : inflate(data.subarray(4));
}
