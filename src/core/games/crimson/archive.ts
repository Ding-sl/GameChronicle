/**
 * Reader for Crimson Desert's archives: each numbered folder of the install (`0008`,
 * `0026`…) holds an index `0.pamt` and data files `<n>.paz`. Also the two file formats the
 * module needs from them: string tables (`.paloc`) and static-info tables
 * (`.staticinfoheader` + `.staticinfobody`). See docs/crimson-desert.md#archives.
 */
import { joinPath, type Io } from "../../io";
import { lz4Block } from "../lz4";
import { decryptByName } from "./crypto";

export interface ArchiveEntry {
  /** Path inside the archives, with forward slashes: `gamedata/stringtable/binary__/fre/quest.paloc`. */
  path: string;
  pazFile: string;
  offset: number;
  storedSize: number;
  size: number;
  /** 0 stored, 2 LZ4 block. */
  compression: number;
}

const NO_PARENT = 0xffffffff;
const FOLDER_RECORD_SIZE = 16;
const FILE_RECORD_SIZE = 20;
const COMPRESSION_LZ4 = 2;
const FOLDER_NAME = /^\d{4}$/;

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/**
 * A tree of names: each node gives its parent and a piece of the path. In the compact layout
 * (game version 2.04 and later) the parent is a LEB128 distance back to it.
 */
function readTree(bytes: Uint8Array, start: number, end: number, isCompact: boolean): Map<number, [number, string]> {
  const view = viewOf(bytes);
  const decoder = new TextDecoder();
  const nodes = new Map<number, [number, string]>();
  let pos = start;
  while (pos < end) {
    const at = pos - start;
    let parent: number;
    if (isCompact) {
      let distance = 0;
      let shift = 0;
      let byte;
      do {
        byte = bytes[pos++];
        distance += (byte & 0x7f) * 2 ** shift;
        shift += 7;
      } while (byte & 0x80);
      parent = distance ? at - distance : NO_PARENT;
    } else {
      parent = view.getUint32(pos, true);
      pos += 4;
    }
    const length = bytes[pos++];
    nodes.set(at, [parent, decoder.decode(bytes.subarray(pos, pos + length))]);
    pos += length;
  }
  return nodes;
}

function pathOf(tree: Map<number, [number, string]>, node: number): string {
  const parts: string[] = [];
  for (let at = node; at !== NO_PARENT; ) {
    const entry = tree.get(at);
    if (!entry) break;
    parts.push(entry[1]);
    at = entry[0];
  }
  return parts.reverse().join("");
}

/** Every file listed in one folder's `0.pamt`. */
export function parsePamt(bytes: Uint8Array, folderDir: string): ArchiveEntry[] {
  const view = viewOf(bytes);
  let pos = 4;
  const pazCount = view.getUint32(pos, true);
  pos += 12 + pazCount * 8 + Math.max(pazCount - 1, 0) * 4;
  const folderTreeSize = view.getUint32(pos, true);
  pos += 4;
  let isCompact = folderTreeSize > 0 && bytes[pos] === 0;
  const folderTree = readTree(bytes, pos, pos + folderTreeSize, isCompact);
  pos += folderTreeSize;
  const nameTreeSize = view.getUint32(pos, true);
  pos += 4;
  if (folderTreeSize === 0 && nameTreeSize > 0) isCompact = bytes[pos] === 0;
  const nameTree = readTree(bytes, pos, pos + nameTreeSize, isCompact);
  pos += nameTreeSize;

  const folderCount = view.getUint32(pos, true);
  pos += 4;
  const folderOfFile = new Map<number, string>();
  for (let i = 0; i < folderCount; i++, pos += FOLDER_RECORD_SIZE) {
    const folder = pathOf(folderTree, view.getUint32(pos + 4, true)).replace(/^\/+|\/+$/g, "");
    const first = view.getUint32(pos + 8, true);
    const count = view.getUint32(pos + 12, true);
    for (let f = first; f < first + count; f++) folderOfFile.set(f, folder);
  }

  const fileCount = view.getUint32(pos, true);
  pos += 4;
  const recordsEnd = pos + fileCount * FILE_RECORD_SIZE;
  let extensions: string[] = [];
  if (isCompact) {
    const size = view.getUint32(recordsEnd, true);
    extensions = new TextDecoder().decode(bytes.subarray(recordsEnd + 4, recordsEnd + 4 + size - 1)).split("\0");
  }
  const entries: ArchiveEntry[] = [];
  for (let i = 0; i < fileCount; i++) {
    const at = pos + i * FILE_RECORD_SIZE;
    const flags = view.getUint32(at + 16, true);
    const name = pathOf(nameTree, view.getUint32(at, true)) + (isCompact ? (extensions[flags >>> 24] ?? "") : "");
    entries.push({
      path: `${folderOfFile.get(i) ?? ""}/${name}`,
      pazFile: joinPath(folderDir, `${flags & 0xffff}.paz`),
      offset: view.getUint32(at + 4, true),
      storedSize: view.getUint32(at + 8, true),
      size: view.getUint32(at + 12, true),
      compression: (flags >>> 16) & 0xf,
    });
  }
  return entries;
}

/**
 * Finds these paths in the install's archives. Folders are read smallest index first (the
 * language folders are tiny), until every path is found.
 */
export async function findEntries(io: Io, gameDir: string, paths: string[]): Promise<Map<string, ArchiveEntry>> {
  const wanted = new Set(paths);
  const found = new Map<string, ArchiveEntry>();
  const folders = [];
  for (const entry of await io.listDir(gameDir)) {
    if (!entry.isDir || !FOLDER_NAME.test(entry.name)) continue;
    const pamt = joinPath(gameDir, entry.name, "0.pamt");
    const info = (await io.listDir(joinPath(gameDir, entry.name))).find((e) => e.name === "0.pamt");
    if (info) folders.push({ dir: joinPath(gameDir, entry.name), pamt, size: info.size });
  }
  folders.sort((a, b) => a.size - b.size);
  for (const folder of folders) {
    if (found.size === wanted.size) break;
    for (const entry of parsePamt(await io.readBytes(folder.pamt), folder.dir)) {
      if (wanted.has(entry.path) && !found.has(entry.path)) found.set(entry.path, entry);
    }
  }
  return found;
}

export async function readEntry(io: Io, entry: ArchiveEntry): Promise<Uint8Array> {
  const stored = await io.readBytes(entry.pazFile, entry.storedSize, entry.offset);
  if (entry.compression === COMPRESSION_LZ4) return lz4Block(stored, entry.size);
  if (entry.compression !== 0) throw new Error(`Unsupported compression ${entry.compression} for ${entry.path}`);
  return stored;
}

const PALOC_MAGIC = "paloc";
const PALOC_HEADER_SIZE = 0x200;

/**
 * A string table: text by key. The file is encrypted by its name, then holds an LZ4 block
 * of entries `8 bytes, u32 length + key (decimal digits), u32 length + UTF-8 text`.
 */
export function parsePaloc(stored: Uint8Array, fileName: string): Map<string, string> {
  const bytes = decryptByName(stored, fileName);
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== PALOC_MAGIC) throw new Error(`Not a string table: ${fileName}`);
  const view = viewOf(bytes);
  const storedSize = view.getUint32(9, true);
  const size = view.getUint32(13, true);
  const body = lz4Block(bytes.subarray(PALOC_HEADER_SIZE, PALOC_HEADER_SIZE + storedSize), size);
  const bodyView = viewOf(body);
  const decoder = new TextDecoder();
  const strings = new Map<string, string>();
  let pos = 0;
  while (pos + 16 <= body.length) {
    pos += 8;
    const keyLength = bodyView.getUint32(pos, true);
    const key = decoder.decode(body.subarray(pos + 4, pos + 4 + keyLength));
    pos += 4 + keyLength;
    const textLength = bodyView.getUint32(pos, true);
    strings.set(key, decoder.decode(body.subarray(pos + 4, pos + 4 + textLength)));
    pos += 4 + textLength;
  }
  return strings;
}

/** A static-info table: one record per key, read on demand. */
export interface StaticTable {
  has(key: number): boolean;
  /** The record of this key; undefined when absent. */
  record(key: number): Uint8Array | undefined;
  /** Developer name of this record (`Knowledge_Oats`); undefined when absent. */
  name(key: number): string | undefined;
}

interface StaticRecord {
  name: string;
  start: number;
  end: number;
}

/** The header's records, or null when it does not hold exactly that with this width of count. */
function readStaticHeader(header: Uint8Array, countSize: 2 | 4): Map<number, StaticRecord> | null {
  if (header.length < countSize) return null;
  const view = viewOf(header);
  const decoder = new TextDecoder();
  const count = countSize === 2 ? view.getUint16(0, true) : view.getUint32(0, true);
  const records = new Map<number, StaticRecord>();
  let pos: number = countSize;
  for (let i = 0; i < count; i++) {
    if (pos + 8 > header.length) return null;
    const key = view.getUint32(pos, true);
    const nameAt = pos + 8;
    const nameEnd = nameAt + view.getUint32(pos + 4, true);
    if (nameEnd + 8 > header.length) return null;
    const start = view.getUint32(nameEnd, true);
    const size = view.getUint32(nameEnd + 4, true);
    records.set(key, { name: decoder.decode(header.subarray(nameAt, nameEnd)), start, end: start + size });
    pos = nameEnd + 8;
  }
  return pos === header.length ? records : null;
}

/**
 * The header lists `(key, name, offset in body, size)` after a count of 2 or 4 bytes
 * depending on the table, which the header's size tells apart.
 */
export function parseStaticTable(header: Uint8Array, body: Uint8Array): StaticTable {
  const records = readStaticHeader(header, 2) ?? readStaticHeader(header, 4);
  if (!records) throw new Error("Unknown static-info header layout");
  for (const { end } of records.values()) {
    if (end > body.length) throw new Error("Static-info record outside its table");
  }
  return {
    has: (key) => records.has(key),
    record(key) {
      const found = records.get(key);
      return found && body.subarray(found.start, found.end);
    },
    name: (key) => records.get(key)?.name,
  };
}
