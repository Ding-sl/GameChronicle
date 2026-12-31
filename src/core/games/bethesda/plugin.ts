/**
 * Minimal reader for plugins (.esm/.esp/.esl): header, masters, and the records
 * the plugin itself defines.
 *
 * Record: char[4] type, u32 data size, u32 flags, u32 form id, 8 bytes of version info,
 * then the data (subrecords). GRUP: "GRUP", u32 size including its 24-byte header, then
 * records and nested groups. Subrecord: char[4] type, u16 size, data; an "XXXX" subrecord
 * gives the u32 size of the next one.
 */
import { inflate } from "../zlib";
import { decodeText } from "./strings";

export const RECORD_HEADER_SIZE = 24;
const FLAG_LOCALIZED = 0x80;
const FLAG_COMPRESSED = 0x40000;
const OBJECT_MASK = 0xffffff;

export interface Subrecord {
  type: string;
  data: Uint8Array;
}

export interface PluginRecord {
  type: string;
  subrecords: Subrecord[];
}

export interface Plugin {
  name: string;
  masters: string[];
  /** Text fields (FULL…) hold string ids into the plugin's .strings files. */
  isLocalized: boolean;
  bytes: Uint8Array;
  /** Object id (low 24 bits) of each record the plugin defines -> record offset. */
  ownRecords: Map<number, number>;
}

/** The four letters at the start of a record, a group or a subrecord. */
export const typeAt = (bytes: Uint8Array, start: number) =>
  String.fromCharCode(bytes[start], bytes[start + 1], bytes[start + 2], bytes[start + 3]);

export function parseSubrecords(data: Uint8Array): Subrecord[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: Subrecord[] = [];
  let p = 0;
  let nextSize: number | null = null;
  while (p + 6 <= data.length) {
    const type = typeAt(data, p);
    let size = view.getUint16(p + 4, true);
    if (type === "XXXX") {
      nextSize = view.getUint32(p + 6, true);
      p += 6 + size;
      continue;
    }
    if (nextSize !== null) {
      size = nextSize;
      nextSize = null;
    }
    out.push({ type, data: data.subarray(p + 6, p + 6 + size) });
    p += 6 + size;
  }
  return out;
}

/** Null-terminated text of a subrecord (non-localized plugins). */
export function zstring(data: Uint8Array): string {
  const end = data.indexOf(0);
  return decodeText(data.subarray(0, end < 0 ? data.length : end));
}

export interface PluginHeader {
  flags: number;
  masters: string[];
  isLocalized: boolean;
  /** Bytes the header takes: the plugin's groups follow. */
  size: number;
}

/** Its errors, and those of `parsePlugin`, do not name the plugin: the copied diagnostics would tell which mods are installed. */
export function parsePluginHeader(bytes: Uint8Array): PluginHeader {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (typeAt(bytes, 0) !== "TES4") throw new Error("Not a plugin");
  const size = RECORD_HEADER_SIZE + view.getUint32(4, true);
  const flags = view.getUint32(8, true);
  const masters = parseSubrecords(bytes.subarray(RECORD_HEADER_SIZE, size))
    .filter((s) => s.type === "MAST")
    .map((s) => zstring(s.data));
  return { flags, masters, isLocalized: (flags & FLAG_LOCALIZED) !== 0, size };
}

export function parsePlugin(name: string, bytes: Uint8Array): Plugin {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { masters, isLocalized, size: headerSize } = parsePluginHeader(bytes);

  // A record is the plugin's own when the index byte of its form id is not one of its
  // masters (the engine maps any higher index to the plugin itself).
  const ownRecords = new Map<number, number>();
  const stack: [number, number][] = [[headerSize, bytes.length]];
  while (stack.length > 0) {
    let [p, end] = stack.pop()!;
    while (p + RECORD_HEADER_SIZE <= end) {
      const size = view.getUint32(p + 4, true);
      if (typeAt(bytes, p) === "GRUP") {
        // A group's size counts its own header; a smaller one would never move on.
        if (size < RECORD_HEADER_SIZE) throw new Error(`Malformed group in a plugin, at ${p}`);
        stack.push([p + RECORD_HEADER_SIZE, p + size]);
        p += size;
        continue;
      }
      const formId = view.getUint32(p + 12, true);
      if (formId >>> 24 >= masters.length) ownRecords.set(formId & OBJECT_MASK, p);
      p += RECORD_HEADER_SIZE + size;
    }
  }
  return { name, masters, isLocalized, bytes, ownRecords };
}

/** Type of a record the plugin defines ("CELL"…), without reading it; null if absent. */
export function ownRecordType(plugin: Plugin, objectId: number): string | null {
  const p = plugin.ownRecords.get(objectId);
  return p === undefined ? null : typeAt(plugin.bytes, p);
}

export async function readRecord(plugin: Plugin, objectId: number): Promise<PluginRecord | null> {
  const p = plugin.ownRecords.get(objectId);
  return p === undefined ? null : readRecordAt(plugin.bytes, p);
}

/** The record that starts at `p`. */
export async function readRecordAt(bytes: Uint8Array, p: number): Promise<PluginRecord> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = view.getUint32(p + 4, true);
  const flags = view.getUint32(p + 8, true);
  let data = bytes.subarray(p + RECORD_HEADER_SIZE, p + RECORD_HEADER_SIZE + size);
  // Compressed records: u32 uncompressed size, then a zlib stream.
  if (flags & FLAG_COMPRESSED) data = await inflate(data.subarray(4));
  return { type: typeAt(bytes, p), subrecords: parseSubrecords(data) };
}

/** Plugin and object id a form id stored inside `plugin` points to. */
export function originOf(plugin: Plugin, formId: number): { plugin: string; objectId: number } {
  const index = formId >>> 24;
  return {
    plugin: index < plugin.masters.length ? plugin.masters[index] : plugin.name,
    objectId: formId & OBJECT_MASK,
  };
}
