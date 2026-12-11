/**
 * Skyrim SE save files.
 *
 * Name: <Kind><n>_<charId>_<0|1>_<name hex>_<cell EditorID>_<hhhhmm playtime>_<yyyymmddhhmmss>_<level>_<n>.ess
 * (history files of mods reuse the same base name with .json, and outlive rotated autosaves)
 * Header (.ess): "TESV_SAVEGAME", u32 header size, u32 version, u32 save number,
 * wstring player name, u32 level, wstring location, wstring playtime "hhh.mm.ss",
 * wstring race EditorID, ... (wstring = u16 length + cp1252 bytes).
 */
import { decodeLz4Block } from "./compression";

const NAME_RE =
  /^([A-Za-z]+)(\d+)_([0-9A-F]{8})_\d_([0-9A-F]*)_(.+)_(\d+)_(\d{14})_(\d+)_\d+$/;

export interface SaveName {
  base: string;
  kind: string;
  characterId: string;
  characterName: string;
  cell: string;
  realTimeMs: number;
  /** From the name's "hhhhmm" field (minute precision). */
  playtimeSec: number;
  level: number;
}

export function decodeHexName(hex: string): string {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return decodeText(bytes);
}

/** UTF-8 when valid, Windows-1252 otherwise (Skyrim writes either depending on the mod). */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Parses a save base name (without extension); null when it is not a save. */
export function parseSaveName(base: string): SaveName | null {
  const m = NAME_RE.exec(base);
  if (!m) return null;
  const t = m[7];
  const realTimeMs = new Date(
    Number(t.slice(0, 4)),
    Number(t.slice(4, 6)) - 1,
    Number(t.slice(6, 8)),
    Number(t.slice(8, 10)),
    Number(t.slice(10, 12)),
    Number(t.slice(12, 14)),
  ).getTime();
  return {
    base,
    kind: m[1],
    characterId: m[3],
    characterName: decodeHexName(m[4]),
    cell: m[5],
    realTimeMs,
    playtimeSec: Number(m[6].slice(0, -2)) * 3600 + Number(m[6].slice(-2)) * 60,
    level: Number(m[8]),
  };
}

export interface SaveHeader {
  playerName: string;
  level: number;
  location: string;
  playtimeSec: number;
}

export const HEADER_READ_BYTES = 1024;
const MAGIC = "TESV_SAVEGAME";

export function parseSaveHeader(bytes: Uint8Array): SaveHeader {
  const magic = new TextDecoder("ascii").decode(bytes.subarray(0, MAGIC.length));
  if (magic !== MAGIC) throw new Error("not a Skyrim SE save (bad magic)");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = MAGIC.length + 12; // header size, version, save number
  const readWString = (): string => {
    const length = view.getUint16(offset, true);
    offset += 2;
    const text = decodeText(bytes.subarray(offset, offset + length));
    offset += length;
    return text;
  };
  const playerName = readWString();
  const level = view.getUint32(offset, true);
  offset += 4;
  const location = readWString();
  const playtime = readWString();
  return { playerName, level, location, playtimeSec: parsePlaytime(playtime) };
}

/** What resolving a form reference of this save needs: its load order and form id table. */
export interface SaveTables {
  plugins: string[];
  lightPlugins: string[];
  /** Form ids that RefIDs of type 0 point to (1-based index). */
  formIds: Uint32Array;
}

/** The decompressed body of a save, with where its change forms start. */
export interface SaveBody extends SaveTables {
  body: Uint8Array;
  changeFormsAt: number;
  changeFormCount: number;
}

const COMPRESSION_NONE = 0;
const COMPRESSION_LZ4 = 2;
/** Form version from which saves list light plugins apart. */
const LIGHT_PLUGINS_FORM_VERSION = 78;

/**
 * Reads the load order and the form id table of a whole .ess file.
 * After the header: screenshot (width * height * 4), then for compressed saves u32
 * uncompressed size, u32 compressed size and an LZ4 block. Body: u8 form version, u32
 * plugin info size, u8 count + wstrings, u16 count + wstrings (light plugins), then the
 * file location table, 10 u32: offsets of the form id array count, of the table that
 * follows it, of global data tables 1 and 2, of the change forms, of global data table 3
 * (all relative to the uncompressed file), then the counts of global data tables 1, 2, 3
 * and of change forms.
 */
export function parseSaveTables(bytes: Uint8Array): SaveBody {
  const magic = new TextDecoder("ascii").decode(bytes.subarray(0, MAGIC.length));
  if (magic !== MAGIC) throw new Error("not a Skyrim SE save (bad magic)");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = view.getUint32(MAGIC.length, true);
  const headerStart = MAGIC.length + 4;
  let offset = headerStart;
  const skipWString = () => (offset += 2 + view.getUint16(offset, true));
  const version = view.getUint32(offset, true);
  offset += 8; // version, save number
  skipWString(); // player name
  offset += 4; // level
  skipWString(); // location
  skipWString(); // playtime
  skipWString(); // race
  offset += 2 + 4 + 4 + 8; // sex, current xp, level-up xp, file time
  const shotWidth = view.getUint32(offset, true);
  const shotHeight = view.getUint32(offset + 4, true);
  const compression = version >= 12 ? view.getUint16(offset + 8, true) : COMPRESSION_NONE;

  // Bytes before the body in the uncompressed file: offsets in the body count them.
  const bodyBase = headerStart + headerSize + shotWidth * shotHeight * 4;
  let body: Uint8Array;
  if (compression === COMPRESSION_LZ4) {
    const size = view.getUint32(bodyBase, true);
    const compressed = view.getUint32(bodyBase + 4, true);
    body = new Uint8Array(size);
    decodeLz4Block(bytes, body, bodyBase + 8, bodyBase + 8 + compressed);
  } else if (compression === COMPRESSION_NONE) {
    body = bytes.subarray(bodyBase);
  } else {
    throw new Error(`unsupported save compression (${compression})`);
  }

  const bodyView = new DataView(body.buffer, body.byteOffset, body.byteLength);
  let p = 0;
  const readWString = (): string => {
    const length = bodyView.getUint16(p, true);
    const text = decodeText(body.subarray(p + 2, p + 2 + length));
    p += 2 + length;
    return text;
  };
  const formVersion = body[p++];
  p += 4; // plugin info size
  const plugins: string[] = [];
  for (let n = body[p++], i = 0; i < n; i++) plugins.push(readWString());
  const lightPlugins: string[] = [];
  if (formVersion >= LIGHT_PLUGINS_FORM_VERSION) {
    const count = bodyView.getUint16(p, true);
    p += 2;
    for (let i = 0; i < count; i++) lightPlugins.push(readWString());
  }
  const countAt = bodyView.getUint32(p, true) - bodyBase;
  const nextTableAt = bodyView.getUint32(p + 4, true) - bodyBase;
  const count = bodyView.getUint32(countAt, true);
  const end = countAt + 4 + count * 4;
  // The visited worldspace array sits between the form id array and the next table.
  if (end + 4 + bodyView.getUint32(end, true) * 4 !== nextTableAt) {
    throw new Error("form table not found in the save");
  }
  const formIds = new Uint32Array(count);
  for (let i = 0; i < count; i++) formIds[i] = bodyView.getUint32(countAt + 4 + i * 4, true);
  return {
    plugins,
    lightPlugins,
    formIds,
    body,
    changeFormsAt: bodyView.getUint32(p + 16, true) - bodyBase,
    changeFormCount: bodyView.getUint32(p + 36, true),
  };
}

/** "002.30.00" -> seconds. */
export function parsePlaytime(text: string): number {
  const parts = text.split(".").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}
