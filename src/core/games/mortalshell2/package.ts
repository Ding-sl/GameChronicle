/**
 * Reader for the game's assets (Unreal Engine 5 packages as stored in IoStore archives):
 * their names, their exports and the texts these hold. An export's properties carry no
 * name; only what the module needs is recognized in them. See docs/mortal-shell-2.md.
 */
import { Reader } from "../unreal/gvas";

/** Positions in the package's header. */
const AT_HEADER_SIZE = 4;
const AT_EXPORTS = 32;
const AT_NAMES = 60;
const NAME_HASHES_HEADER = 8;
const NAME_HASH_SIZE = 8;
const EXPORT_SIZE = 72;
const NAME_INDEX_MASK = 0x3fffffff;
const UTF16_FLAG = 0x8000;
/** A name's suffix beyond this is some other number. */
const MAX_NAME_NUMBER = 10_000;

export interface PackageExport {
  name: string;
  /** The export this one belongs to, by its position in the list. */
  outer?: number;
  data: Uint8Array;
}

export interface GamePackage {
  names: string[];
  exports: PackageExport[];
}

const latin1 = new TextDecoder("latin1");
const utf16 = new TextDecoder("utf-16le");

const numbered = (name: string, number: number) => (number > 0 ? `${name}_${number - 1}` : name);

export function readPackage(bytes: Uint8Array): GamePackage {
  const start = new Reader(bytes);
  if (start.u32() !== 0) throw new Error("Package with version information not read");
  const headerSize = new Reader(bytes, AT_HEADER_SIZE).u32();
  const exportsRange = new Reader(bytes, AT_EXPORTS);
  const exportsAt = exportsRange.u32();
  const exportsEnd = exportsRange.u32();

  const names: string[] = [];
  const r = new Reader(bytes, AT_NAMES);
  const nameCount = r.u32();
  r.u32(); // size of the names
  if (nameCount > 0) {
    r.take(NAME_HASHES_HEADER + nameCount * NAME_HASH_SIZE);
    const lengths = r.take(nameCount * 2);
    for (let i = 0; i < nameCount; i++) {
      const length = lengths[i * 2] * 256 + lengths[i * 2 + 1];
      names.push(length & UTF16_FLAG ? utf16.decode(r.take((length & ~UTF16_FLAG) * 2)) : latin1.decode(r.take(length)));
    }
  }

  const exports: PackageExport[] = [];
  for (let at = exportsAt; at + EXPORT_SIZE <= exportsEnd; at += EXPORT_SIZE) {
    const entry = new Reader(bytes, at);
    const offset = Number(entry.u64());
    const size = Number(entry.u64());
    const name = names[entry.u32() & NAME_INDEX_MASK];
    const number = entry.u32();
    const outer = entry.u32();
    const isExport = entry.u32() === 0; // otherwise an outer in another package, or none
    if (name === undefined) throw new Error("Package export without a name");
    exports.push({
      name: numbered(name, number),
      ...(isExport ? { outer } : {}),
      data: new Reader(bytes, headerSize + offset).take(size),
    });
  }
  return { names, exports };
}

/** The name written at a position (its number in the list, then a suffix); undefined when there is none. */
export function nameAt(data: Uint8Array, at: number, names: string[]): string | undefined {
  if (at + 8 > data.length) return undefined;
  const r = new Reader(data, at);
  const name = names[r.u32()];
  const number = r.u32();
  return name === undefined || number > MAX_NAME_NUMBER ? undefined : numbered(name, number);
}

/** A text of the game: where its translations are, and the original when the asset holds it. */
export interface TextRef {
  table: string;
  key: string;
  source?: string;
}

const TEXT_IN_ASSET = 0;
const TEXT_IN_TABLE = 11;
const TEXT_EMPTY = 0xff;
const MAX_TEXT_FLAGS = 0xff;
/** Keys of the texts written in an asset. */
const ASSET_TEXT_KEY = /^[0-9A-F]{32}$/;

/**
 * The text at a position, and where it ends; null when there is none. `ref` is absent for an
 * empty text.
 */
export function readTextAt(data: Uint8Array, at: number, names: string[]): { ref?: TextRef; end: number } | null {
  if (at + 9 > data.length) return null;
  try {
    const r = new Reader(data, at);
    if (r.u32() > MAX_TEXT_FLAGS) return null;
    const kind = r.u8();
    if (kind === TEXT_EMPTY) return r.u32() === 0 ? { end: r.pos } : null;
    if (kind === TEXT_IN_ASSET) {
      const table = r.fstring();
      const key = r.fstring();
      if (!ASSET_TEXT_KEY.test(key)) return null;
      return { ref: { table, key, source: r.fstring() }, end: r.pos };
    }
    if (kind === TEXT_IN_TABLE) {
      const table = nameAt(data, r.pos, names);
      r.take(8);
      const key = r.fstring();
      if (!table || !key) return null;
      return { ref: { table: table.split(".").pop()!, key }, end: r.pos };
    }
  } catch {
    // Not a text: its lengths lead out of the data.
  }
  return null;
}

export interface FoundText extends TextRef {
  at: number;
  end: number;
}

/** The texts found in an export's data before `end`. */
export function findTexts(data: Uint8Array, names: string[], end = data.length): FoundText[] {
  const texts: FoundText[] = [];
  for (let at = 0; at < end; ) {
    // Quick refusal: the flags' three high bytes are 0, and the kind follows.
    const kind = data[at + 4];
    const isCandidate = data[at + 1] === 0 && data[at + 2] === 0 && data[at + 3] === 0 && (kind === TEXT_IN_ASSET || kind === TEXT_IN_TABLE);
    const text = isCandidate ? readTextAt(data, at, names) : null;
    if (text?.ref) {
      texts.push({ ...text.ref, at, end: text.end });
      at = text.end;
    } else {
      at++;
    }
  }
  return texts;
}
