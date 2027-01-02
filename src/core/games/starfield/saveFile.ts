/**
 * Starfield saves (.sfs): file names, container, header, load order and change forms. The
 * layout comes from FORMAT.md of sf-save-reader (taosecurity, MIT) and was checked on real
 * saves; see docs/starfield.md#saves.
 */
import { readVsval, type FormTables } from "../bethesda/forms";
import { decodeHexName, parseNamePlaytime, parseNameTime } from "../bethesda/saveName";
import { decodeText } from "../bethesda/strings";
import { inflate } from "../zlib";

/** What the name of a save says; the name is unique, as it holds the date. */
export interface SaveName {
  file: string;
  characterId: string;
  characterName: string;
  realTimeMs: number;
  playtimeSec: number;
  level: number;
  /** 0 for the first one, one more each time the player goes through the Unity. */
  universe: number;
}

/**
 * "Save3_0A1B2C3D_4272796E6A61_000340_20260412183005_3_0_4". A session played with mods has
 * a letter instead of the underscore before the character's name.
 */
const NAME_RE = /^[A-Za-z]+\d*_([0-9A-F]{8})(?:_|S?M|S)((?:[0-9A-F]{2})+)_(\d{3,})_(\d{14})_(\d+)_(\d+)_\d+$/;

export function parseSaveName(file: string): SaveName | null {
  const m = NAME_RE.exec(file);
  if (!m) return null;
  return {
    file,
    characterId: m[1],
    characterName: decodeHexName(m[2]),
    playtimeSec: parseNamePlaytime(m[3]),
    realTimeMs: parseNameTime(m[4], true),
    level: Number(m[5]),
    universe: Number(m[6]),
  };
}

const CONTAINER_MAGIC = "BCPS";
const SAVE_MAGIC = "SFS_SAVEGAME";
const CONTAINER_HEADER_SIZE = 0x48;
/** Far above any real save: a damaged size must not fill the memory. */
const MAX_SAVE_SIZE = 1 << 30;
const MAX_CHUNK_SIZE = 1 << 26;
/** What the header takes, with a wide margin: it is in the first chunk. */
export const HEADER_READ_BYTES = 1 << 20;
/** Same layout in all of them; nothing says so of the others. */
const OLDEST_VERSION = 140;
const NEWEST_VERSION = 153;

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

const isZlib = (bytes: Uint8Array) => bytes[0] === 0x78 && ((bytes[0] << 8) | bytes[1]) % 31 === 0;

/** A chunk that zlib would not shrink is stored as is, and may start like a zlib stream by chance. */
async function unpackFullSize(chunk: Uint8Array): Promise<Uint8Array> {
  if (!isZlib(chunk)) return chunk;
  try {
    const unpacked = await inflate(chunk);
    return unpacked.length === chunk.length ? unpacked : chunk;
  } catch {
    return chunk;
  }
}

/** The save itself, from its zlib chunks; `isStartOnly`: the first chunk is enough. */
export async function unpackSave(bytes: Uint8Array, isStartOnly = false): Promise<Uint8Array> {
  if (bytes.length < CONTAINER_HEADER_SIZE || ascii(bytes, 0, 4) !== CONTAINER_MAGIC) throw new Error("Not a Starfield save");
  const view = viewOf(bytes);
  const u64 = (at: number) => Number(view.getBigUint64(at, true));
  const [table, first, size, chunkSize, align] = [u64(0x08), u64(0x18), u64(0x20), u64(0x30), u64(0x38)];
  if (size === 0 || size > MAX_SAVE_SIZE || chunkSize === 0 || chunkSize > MAX_CHUNK_SIZE || align === 0) {
    throw new Error("Damaged save: impossible sizes");
  }
  const out = new Uint8Array(isStartOnly ? Math.min(size, chunkSize) : size);
  let from = first;
  for (let done = 0, i = 0; done < out.length; i++) {
    const packedSize = view.getUint32(table + i * 4, true);
    const packed = bytes.subarray(from, from + packedSize);
    if (packedSize === 0 || packed.length < packedSize) throw new Error("Save cut short");
    const expected = Math.min(chunkSize, size - done);
    const chunk = packedSize === expected ? await unpackFullSize(packed) : await inflate(packed);
    if (chunk.length !== expected) throw new Error("Damaged save: a chunk has another size than expected");
    out.set(chunk, done);
    done += expected;
    from += Math.ceil(packedSize / align) * align;
  }
  return out;
}

/** Reads a save value after value; past the end, an error. */
export class Cursor {
  private readonly view: DataView;
  constructor(
    readonly bytes: Uint8Array,
    public at: number,
  ) {
    this.view = viewOf(bytes);
  }
  u8 = () => this.view.getUint8(this.at++);
  u16 = () => this.view.getUint16((this.at += 2) - 2, true);
  u32 = () => this.view.getUint32((this.at += 4) - 4, true);
  /** Three bytes, big-endian. */
  refId = () => (this.u8() << 16) | (this.u8() << 8) | this.u8();
  text(): string {
    const length = this.u16();
    this.at += length;
    if (this.at > this.bytes.length) throw new Error("Damaged save: a text goes past its end");
    return decodeText(this.bytes.subarray(this.at - length, this.at));
  }
  vsval(): number {
    const [value, next] = readVsval(this.view, this.at);
    this.at = next;
    return value;
  }
}

export interface SaveHeader {
  version: number;
  characterName: string;
  level: number;
  /** "Vectera - Vectera Mine", or the ship's name, in the game's language. */
  location: string;
}

function parseHeader(save: Uint8Array): { header: SaveHeader; next: Cursor } {
  if (ascii(save, 0, SAVE_MAGIC.length) !== SAVE_MAGIC) throw new Error("Not a Starfield save");
  const c = new Cursor(save, SAVE_MAGIC.length);
  const end = c.u32() + c.at;
  c.u32(); // engine version
  const version = c.u8();
  if (version < OLDEST_VERSION || version > NEWEST_VERSION) throw new Error(`Save version ${version} is not known`);
  c.u32(); // save number
  const characterName = c.text();
  const level = c.u32();
  const location = c.text();
  return { header: { version, characterName, level, location }, next: new Cursor(save, end) };
}

/** The header, from the first `HEADER_READ_BYTES` of the file. */
export const readHeader = async (bytes: Uint8Array): Promise<SaveHeader> => parseHeader(await unpackSave(bytes, true)).header;

/** Change form types of the save, where it differs from the plugins' record names. */
export const ACTOR_TYPE = 1;
export const LINE_TYPE = 7;
export const QUEST_TYPE = 8;
export const LOCATION_TYPE = 36;

/** Slots of the table that says where each part of the save is. */
const FORM_IDS = 0;
const FIRST_GLOBALS = 2;
const CHANGE_FORMS = 4;
const CHANGE_FORMS_END = 5;
const FIRST_GLOBALS_COUNT = 6;
const CHANGE_FORM_COUNT = 9;
const TYPE_DIRECTORY = 11;
const TABLE_SLOTS = 25;

export interface SaveBody extends FormTables {
  bytes: Uint8Array;
  header: SaveHeader;
  table: number[];
}

export async function readBody(file: Uint8Array): Promise<SaveBody> {
  const bytes = await unpackSave(file);
  const { header, next: c } = parseHeader(bytes);
  c.u8(); // save version again
  c.text(); // game version of the save
  c.text(); // game version of the character
  const infoSize = c.u16();
  c.u16();
  const infoStart = c.at;
  const plugin = () => {
    const name = c.text();
    if (c.u8() !== 0) {
      for (let i = 0; i < 3; i++) c.text(); // the Creation's name, id and flags
      c.u8();
    }
    return name;
  };
  const list = (count: number) => Array.from({ length: count }, plugin);
  const plugins = list(c.u8());
  const lightPlugins = list(c.u16());
  const mediumPlugins = list(c.u32());
  c.u16();
  if (c.at !== infoStart + infoSize) throw new Error("Load order not understood");
  const table = Array.from({ length: TABLE_SLOTS }, c.u32);
  const ids = new Cursor(bytes, table[FORM_IDS]);
  const formCount = ids.u32();
  // Checked first: the array takes its whole size at once, whatever a damaged count says.
  if (formCount * 4 > bytes.length - ids.at) throw new Error("Damaged save: the forms go past its end");
  const formIds = Uint32Array.from({ length: formCount }, ids.u32);
  return { bytes, header, table, plugins, lightPlugins, mediumPlugins, formIds };
}

export interface ChangeForm {
  type: number;
  refId: number;
  changeFlags: number;
  /** Forms its data names, in the order the data needs them. */
  refs: number[];
  data: Uint8Array;
}

/** Groups of records of one type, in the order they come. */
function typeDirectory(body: SaveBody): { groups: [type: number, count: number][]; end: number } {
  const c = new Cursor(body.bytes, body.table[TYPE_DIRECTORY]);
  const groups = Array.from({ length: c.vsval() }, (): [number, number] => [c.u8(), c.vsval()]);
  if (groups.reduce((sum, [, count]) => sum + count, 0) !== body.table[CHANGE_FORM_COUNT]) {
    throw new Error("Damaged save: the change forms are not all listed");
  }
  return { groups, end: c.at };
}

/** Flags of a change form: which of the optional fields it has. */
const HAS_VERSION = 0x01;
const HAS_CHANGE_FLAGS = 0x02;
const HAS_REFS = 0x08;
const HAS_STRINGS = 0x10;
const HAS_DATA = 0x20;
const UNKNOWN_FIELDS = 0xc0;
const DEFAULT_CHANGE_FLAGS = 0x80008000;

/** The change forms of the wanted types. All are walked through, up to the exact end: an error otherwise. */
export function changeForms(body: SaveBody, wanted: ReadonlySet<number>): ChangeForm[] {
  const c = new Cursor(body.bytes, body.table[CHANGE_FORMS]);
  const out: ChangeForm[] = [];
  for (const [type, count] of typeDirectory(body).groups) {
    for (let i = 0; i < count; i++) {
      const fields = c.u8();
      if (fields & UNKNOWN_FIELDS) throw new Error("Change form not understood");
      if (fields & HAS_VERSION) c.u8();
      const refId = c.refId();
      const changeFlags = fields & HAS_CHANGE_FLAGS ? c.u32() : DEFAULT_CHANGE_FLAGS;
      const refCount = fields & HAS_REFS ? c.vsval() : 0;
      const stringCount = fields & HAS_STRINGS ? c.vsval() : 0;
      const size = fields & HAS_DATA ? c.vsval() : 0;
      const refsAt = c.at;
      const dataAt = refsAt + refCount * 3 + stringCount * 2;
      c.at = dataAt + size;
      if (!wanted.has(type)) continue;
      const refs = new Cursor(body.bytes, refsAt);
      out.push({
        type,
        refId,
        changeFlags,
        refs: Array.from({ length: refCount }, refs.refId),
        data: body.bytes.subarray(dataAt, dataAt + size),
      });
    }
  }
  if (c.at !== body.table[CHANGE_FORMS_END]) throw new Error("Change forms not understood");
  return out;
}

const STATISTICS_ENTRY = 1;
/** Entries before the statistics that hold a single number, without a size. */
const SHORT_ENTRIES = new Set([0, 2]);

/** The game's own counters, by their English name. */
export function readStatistics(body: SaveBody): Record<string, number> {
  const names = new Cursor(body.bytes, typeDirectory(body).end);
  const strings = Array.from({ length: names.u16() }, () => names.text());
  const c = new Cursor(body.bytes, body.table[FIRST_GLOBALS]);
  for (let i = 0; i < body.table[FIRST_GLOBALS_COUNT]; i++) {
    const type = c.u32();
    if (SHORT_ENTRIES.has(type)) {
      c.u32();
      continue;
    }
    if (type !== STATISTICS_ENTRY) break;
    const nameIndexes = Array.from({ length: c.vsval() }, c.u16);
    c.u32(); // size
    const out: Record<string, number> = {};
    const count = c.u32();
    for (let k = 0; k < count; k++) {
      c.u8(); // category
      const value = c.u32();
      const name = strings[nameIndexes[k]];
      if (name) out[name] = value;
    }
    return out;
  }
  throw new Error("Statistics not found");
}
