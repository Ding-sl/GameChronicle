/**
 * Reader for Unreal Engine localization files (`.locres`, versions 2 to 4): text by
 * namespace and key. See docs/unreal-engine.md.
 */
import { Reader } from "./gvas";

const MAGIC = "0e147475674a03fc4a15909dc3377f1b";
const MIN_VERSION = 2;
const MAX_VERSION = 4;
const MAGIC_SIZE = 16;

export type LocresTexts = Map<string, Map<string, string>>;

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Texts of the namespaces asked for, by namespace then key. */
export function readLocres(bytes: Uint8Array, namespaces: ReadonlySet<string>): LocresTexts {
  const r = new Reader(bytes);
  if (hex(r.take(MAGIC_SIZE)) !== MAGIC) throw new Error("Not a locres file");
  const version = r.u8();
  if (version < MIN_VERSION || version > MAX_VERSION) throw new Error(`Locres version ${version} not read`);
  const stringsAt = Number(r.i64());
  r.u32(); // entry count

  const table = new Reader(bytes, stringsAt);
  const strings: string[] = [];
  const count = table.i32();
  for (let i = 0; i < count; i++) {
    strings.push(table.fstring());
    if (version >= 3) table.u32(); // reference count
  }

  const texts: LocresTexts = new Map();
  const namespaceCount = r.u32();
  for (let n = 0; n < namespaceCount; n++) {
    r.u32(); // hash
    const namespace = r.fstring();
    const keys = new Map<string, string>();
    const keyCount = r.u32();
    for (let k = 0; k < keyCount; k++) {
      r.u32(); // hash
      const key = r.fstring();
      r.u32(); // hash of the source text
      const index = r.i32();
      if (version >= 4) r.u32(); // a number of no use here
      const text = strings[index];
      if (text === undefined) throw new Error(`Locres string ${index} missing`);
      keys.set(key, text);
    }
    if (namespaces.has(namespace)) texts.set(namespace, keys);
  }
  return texts;
}
