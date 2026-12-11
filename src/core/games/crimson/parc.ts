/**
 * Reader for the "PARC" serializer of Crimson Desert saves: a self-describing schema (type
 * and field names), a table of top-level objects, then the objects, each with a bitmask of
 * the fields it holds. Only reads; written from observed bytes, see docs/crimson-desert.md#parc.
 */

export interface ParcField {
  name: string;
  typeName: string;
  /** 0 scalar, 1 inline bytes, 2 enum, 3 scalar array, 4 and 5 object, 6 and 7 object list. */
  kind: number;
  /** Size of one scalar, in bytes. */
  size: number;
}

export interface ParcType {
  name: string;
  fields: ParcField[];
}

export type ParcValue = number | Uint8Array | ParcObject | ParcObject[] | number[] | null;

/** A decoded object: present fields by name; `$type` is its type name. */
export interface ParcObject {
  $type: string;
  [field: string]: ParcValue | string;
}

export interface ParcFile {
  types: ParcType[];
  /** Top-level objects, by type name. Decoded on demand by `readObjects`. */
  entries: { typeIndex: number; offset: number; size: number }[];
  bytes: Uint8Array;
}

const MAGIC = [0xff, 0xff, 0x04, 0x00];
const SCHEMA_START = 0x12;
const LIST_HEADER_TAIL = 13;
const NULL_MARK = 1;
/** Field kinds that write a one-byte null mark when absent, 0 before their count when present. */
const HAS_NULL_MARK = new Set([3, 6, 7]);

class Reader {
  readonly view: DataView;
  pos: number;
  constructor(
    readonly bytes: Uint8Array,
    pos = 0,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = pos;
  }
  need(n: number): void {
    if (this.pos + n > this.bytes.length) throw new Error(`PARC: read past the end at ${this.pos}`);
  }
  u8(): number {
    this.need(1);
    return this.bytes[this.pos++];
  }
  u16(): number {
    this.need(2);
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  take(n: number): Uint8Array {
    this.need(n);
    const v = this.bytes.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }
  ascii(n: number): string {
    return new TextDecoder().decode(this.take(n));
  }
}

/** Little-endian unsigned integer of 1 to 8 bytes; above 2^53 loses precision. */
function uint(bytes: Uint8Array): number {
  let v = 0;
  for (let i = bytes.length - 1; i >= 0; i--) v = v * 256 + bytes[i];
  return v;
}

export function parseParc(bytes: Uint8Array): ParcFile {
  if (bytes.length < SCHEMA_START + 6 || MAGIC.some((b, i) => bytes[i] !== b)) {
    throw new Error("Not a Crimson Desert PARC blob");
  }
  const r = new Reader(bytes, SCHEMA_START);
  const typeCount = r.u16();
  const types: ParcType[] = [];
  let name = r.ascii(r.u32());
  for (let t = 0; t < typeCount; t++) {
    const fields: ParcField[] = [];
    const fieldCount = r.u16();
    for (let f = 0; f < fieldCount; f++) {
      const fieldName = r.ascii(r.u32());
      const typeName = r.ascii(r.u32());
      const kind = r.u16();
      const size = r.u16();
      r.u32(); // flags
      fields.push({ name: fieldName, typeName, kind, size });
    }
    types.push({ name, fields });
    if (t < typeCount - 1) name = r.ascii(r.u32());
  }
  r.u32(); // zero
  const entryCount = r.u32();
  r.u32(); // stream size
  const entries = [];
  for (let i = 0; i < entryCount; i++) {
    const typeIndex = r.u32();
    r.u32();
    r.u32();
    const offset = r.u32();
    const size = r.u32();
    entries.push({ typeIndex, offset, size });
  }
  return { types, entries, bytes };
}

function isPresent(mask: Uint8Array, index: number): boolean {
  const byte = mask[index >> 3];
  return byte !== undefined && (byte & (1 << (index & 7))) !== 0;
}

/**
 * Object header, inline before its payload: mask length, mask, type index, a byte, two
 * u32 sentinels, absolute offset of the payload (right after this header).
 */
function readObjectHeader(r: Reader): { mask: Uint8Array; typeIndex: number } {
  const maskLength = r.u16();
  const mask = r.take(maskLength);
  const typeIndex = r.u16();
  r.u8();
  r.u32();
  r.u32();
  const payload = r.u32();
  if (payload !== r.pos) throw new Error(`PARC: object payload at ${payload}, expected ${r.pos}`);
  return { mask, typeIndex };
}

function readFields(file: ParcFile, r: Reader, type: ParcType, mask: Uint8Array, out: ParcObject): void {
  type.fields.forEach((field, index) => {
    if (!isPresent(mask, index)) {
      // An absent array or list still writes its null mark.
      if (HAS_NULL_MARK.has(field.kind) && r.u8() !== NULL_MARK) {
        throw new Error(`PARC: no null mark for absent ${type.name}.${field.name} at ${r.pos - 1}`);
      }
      return;
    }
    switch (field.kind) {
      case 0:
      case 2:
        out[field.name] = field.size <= 8 ? uint(r.take(field.size)) : r.take(field.size);
        return;
      case 1:
        out[field.name] = r.take(r.u32() * field.size);
        return;
      case 3: {
        const marker = r.u8();
        if (marker === NULL_MARK) {
          out[field.name] = null;
          return;
        }
        const count = r.u32();
        const values: number[] = [];
        for (let i = 0; i < count; i++) values.push(uint(r.take(field.size)));
        out[field.name] = values;
        return;
      }
      case 4:
        out[field.name] = readInlineObject(file, r);
        return;
      case 5:
        // Pointer: a byte before the object.
        r.u8();
        out[field.name] = readInlineObject(file, r);
        return;
      default: {
        const marker = r.u8();
        if (marker === NULL_MARK) {
          out[field.name] = null;
          return;
        }
        const count = r.u32();
        r.take(LIST_HEADER_TAIL);
        const items: ParcObject[] = [];
        for (let i = 0; i < count; i++) items.push(readInlineObject(file, r));
        out[field.name] = items;
      }
    }
  });
}

/** An object inside another: header, u32 reserved, fields, u32 size of the payload. */
function readInlineObject(file: ParcFile, r: Reader): ParcObject {
  const { mask, typeIndex } = readObjectHeader(r);
  const type = file.types[typeIndex];
  if (!type) throw new Error(`PARC: unknown type ${typeIndex}`);
  const start = r.pos;
  r.u32();
  const out: ParcObject = { $type: type.name };
  readFields(file, r, type, mask, out);
  const size = r.u32();
  if (size !== r.pos - 4 - start) throw new Error(`PARC: ${type.name} at ${start} has size ${size}, read ${r.pos - 4 - start}`);
  return out;
}

/** Decodes every top-level object of this type. */
export function readObjects(file: ParcFile, typeName: string): ParcObject[] {
  const typeIndex = file.types.findIndex((t) => t.name === typeName);
  if (typeIndex < 0) return [];
  const objects: ParcObject[] = [];
  for (const entry of file.entries) {
    if (entry.typeIndex !== typeIndex) continue;
    const r = new Reader(file.bytes, entry.offset);
    const mask = r.take(r.u16());
    r.u32();
    const out: ParcObject = { $type: typeName };
    readFields(file, r, file.types[typeIndex], mask, out);
    if (r.pos !== entry.offset + entry.size) {
      throw new Error(`PARC: ${typeName} at ${entry.offset} read ${r.pos - entry.offset} of ${entry.size} bytes`);
    }
    objects.push(out);
  }
  return objects;
}
