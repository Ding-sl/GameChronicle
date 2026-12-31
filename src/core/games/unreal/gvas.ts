/**
 * Reader for Unreal Engine save files (GVAS): save version 3 with complete type names in the
 * property tags (UE 5.4 and later), and save version 2 with short ones (UE 4). Only reads.
 * See docs/unreal-engine.md.
 */

/**
 * Byte arrays stay raw (`Uint8Array`): the game nests whole structures in them. Dates are
 * ticks of 100 ns since the year 1.
 */
export type GvasValue = number | bigint | boolean | string | Uint8Array | GvasValue[] | GvasProps | undefined;
export interface GvasProps {
  [name: string]: GvasValue;
}

/** A property type with its parameters: `ArrayProperty(StructProperty(PlanetPlayTracker))`. */
interface TypeName {
  name: string;
  params: TypeName[];
}

const MAGIC = "GVAS";
/** Native structs serialized as fixed-size binary, by size. */
const NATIVE_STRUCTS: Record<string, number> = {
  Guid: 16,
  Timespan: 8,
  Vector: 24,
  Rotator: 24,
  Quat: 32,
  Vector2D: 16,
  LinearColor: 16,
  Color: 4,
  IntPoint: 8,
  IntVector: 12,
};
/** Those made of numbers that are twice as small in Unreal Engine 4. */
const SHORT_NATIVE_STRUCTS: Record<string, number> = { ...NATIVE_STRUCTS, Vector: 12, Rotator: 12, Quat: 16, Vector2D: 8 };
/** The first save version whose tags give complete type names, as far as this reader knows. */
const COMPLETE_TAGS_VERSION = 3;
const MAX_STRING = 1 << 20;
const MAX_TYPE_DEPTH = 16;
const FLAG_ARRAY_INDEX = 0x01;
const FLAG_GUID = 0x02;
const FLAG_EXTENSIONS = 0x04;
const FLAG_BINARY = 0x08;
const FLAG_BOOL_TRUE = 0x10;
const EXTENSION_OVERRIDE = 0x02;

/** Reads forward from `pos`, never past `end`. */
export class Reader {
  private readonly view: DataView;
  constructor(
    readonly bytes: Uint8Array,
    public pos = 0,
    readonly end = bytes.length,
    /** Property tags of Unreal Engine 4: an array, a set or a map does not say which structs it holds. */
    readonly hasShortTags = false,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private need(n: number): number {
    if (n < 0 || this.pos + n > this.end) throw new Error(`GVAS read past the end at ${this.pos}`);
    const at = this.pos;
    this.pos += n;
    return at;
  }
  u8(): number {
    return this.bytes[this.need(1)];
  }
  i32(): number {
    return this.view.getInt32(this.need(4), true);
  }
  u32(): number {
    return this.view.getUint32(this.need(4), true);
  }
  i64(): bigint {
    return this.view.getBigInt64(this.need(8), true);
  }
  u64(): bigint {
    return this.view.getBigUint64(this.need(8), true);
  }
  f32(): number {
    return this.view.getFloat32(this.need(4), true);
  }
  f64(): number {
    return this.view.getFloat64(this.need(8), true);
  }
  /** How many items follow; a negative number would read as none. */
  count(): number {
    const n = this.i32();
    if (n < 0) throw new Error(`GVAS negative count at ${this.pos - 4}`);
    return n;
  }
  take(n: number): Uint8Array {
    const at = this.need(n);
    return this.bytes.subarray(at, at + n);
  }
  /** FString: i32 length with the terminator; negative for UTF-16. */
  fstring(): string {
    const n = this.i32();
    if (Math.abs(n) > MAX_STRING) throw new Error(`GVAS string too long at ${this.pos - 4}`);
    if (n === 0) return "";
    const text = n > 0 ? new TextDecoder("latin1").decode(this.take(n)) : new TextDecoder("utf-16le").decode(this.take(-n * 2));
    return text.replace(/\0+$/, "");
  }
}

export interface GvasFile {
  className: string;
  props: GvasProps;
  /** Where the properties end: a game may write data of its own after them. */
  end: number;
}

export function readGvas(bytes: Uint8Array): GvasFile {
  const head = new Reader(bytes);
  if (new TextDecoder("latin1").decode(head.take(4)) !== MAGIC) throw new Error("Not a GVAS save");
  const hasShortTags = head.i32() < COMPLETE_TAGS_VERSION;
  const r = new Reader(bytes, head.pos, bytes.length, hasShortTags);
  r.i32(); // UE4 package version
  if (!hasShortTags) r.i32(); // UE5 package version
  r.take(6); // engine version: major, minor, patch
  r.u32(); // changelist
  r.fstring(); // branch
  r.i32(); // custom version format
  const customVersions = r.count();
  r.take(customVersions * 20);
  const className = r.fstring();
  if (!hasShortTags) r.u8(); // flag written after the class name since UE 5.5
  const props = readProps(r);
  return { className, props, end: r.pos };
}

/** Tagged properties up to `None`. */
export function readProps(r: Reader): GvasProps {
  if (r.hasShortTags) return readShortTagProps(r);
  const props: GvasProps = {};
  for (;;) {
    const name = r.fstring();
    if (name === "None" || name === "") return props;
    const type = readType(r, 0);
    const size = r.i32();
    const flags = r.u8();
    const index = flags & FLAG_ARRAY_INDEX ? r.i32() : 0;
    if (flags & FLAG_GUID) r.take(16);
    if (flags & FLAG_EXTENSIONS && r.u8() & EXTENSION_OVERRIDE) r.take(2);
    const start = r.pos;
    // A negative size would send the reader back, for ever.
    if (size < 0 || start + size > r.end) throw new Error(`GVAS property of a wrong size at ${start}`);
    const key = index ? `${name}[${index}]` : name;
    if (type.name === "BoolProperty") props[key] = (flags & FLAG_BOOL_TRUE) !== 0;
    else {
      // A value cut short must fail, not go on with the bytes of the next property.
      const value = new Reader(r.bytes, start, start + size, r.hasShortTags);
      try {
        props[key] =
          flags & FLAG_BINARY && type.name === "StructProperty" ? readBinaryStruct(value, type) : readValue(value, type);
      } catch {
        // A type this reader does not know, or a malformed value: the size given by the tag
        // skips it. The property is there without a value, for who needs it to tell.
        props[key] = undefined;
      }
    }
    r.pos = start + size;
  }
}

/** A tag of Unreal Engine 4, up to its value. */
function readShortTag(r: Reader): { name: string; type: TypeName; size: number; index: number; isTrue: boolean } | null {
  const name = r.fstring();
  if (name === "None" || name === "") return null;
  const type: TypeName = { name: r.fstring(), params: [] };
  const size = r.i32();
  const index = r.i32();
  let isTrue = false;
  const addParam = () => type.params.push({ name: r.fstring(), params: [] });
  switch (type.name) {
    case "StructProperty":
      addParam();
      r.take(16); // the struct's GUID
      break;
    case "ArrayProperty":
    case "SetProperty":
    case "ByteProperty":
    case "EnumProperty":
      addParam();
      break;
    case "MapProperty":
      addParam();
      addParam();
      break;
    case "BoolProperty":
      isTrue = r.u8() !== 0;
  }
  if (r.u8()) r.take(16); // the property's GUID
  return { name, type, size, index, isTrue };
}

function readShortTagProps(r: Reader): GvasProps {
  const props: GvasProps = {};
  for (let tag = readShortTag(r); tag; tag = readShortTag(r)) {
    const { name, type, size, index, isTrue } = tag;
    const start = r.pos;
    if (size < 0 || start + size > r.end) throw new Error(`GVAS property of a wrong size at ${start}`);
    const key = index ? `${name}[${index}]` : name;
    if (type.name === "BoolProperty") props[key] = isTrue;
    else {
      const inside = new Reader(r.bytes, start, start + size, r.hasShortTags);
      try {
        const value = readValue(inside, type);
        // Items whose type is not given may be read as something else: the size tells.
        props[key] = inside.pos === inside.end ? value : undefined;
      } catch {
        props[key] = undefined; // skipped by its size, as in readProps
      }
    }
    r.pos = start + size;
  }
  return props;
}

/** The structs of an array in Unreal Engine 4: their type is in a tag before the first one. */
function readShortTagStructs(r: Reader, count: number): GvasValue[] {
  const type = readShortTag(r)?.type;
  if (type?.name !== "StructProperty") throw new Error("GVAS array of structs without their type");
  return Array.from({ length: count }, () => readValue(r, type));
}

/** A struct the engine writes in its own way; undefined for those no module needs. */
function readBinaryStruct(r: Reader, type: TypeName): GvasValue {
  switch (type.params[0]?.name) {
    case "DateTime":
      return r.i64();
    case "GameplayTagContainer": {
      const count = r.count();
      const tags: string[] = [];
      for (let i = 0; i < count; i++) tags.push(r.fstring());
      return tags;
    }
    default:
      return undefined;
  }
}

function readType(r: Reader, depth: number): TypeName {
  if (depth > MAX_TYPE_DEPTH) throw new Error("GVAS type too deep");
  const name = r.fstring();
  const count = r.count();
  const params: TypeName[] = [];
  for (let i = 0; i < count; i++) params.push(readType(r, depth + 1));
  return { name, params };
}

function readValue(r: Reader, type: TypeName): GvasValue {
  switch (type.name) {
    case "IntProperty":
      return r.i32();
    case "UInt32Property":
      return r.u32();
    case "Int64Property":
      return r.i64();
    case "UInt64Property":
      return r.u64();
    case "FloatProperty":
      return r.f32();
    case "DoubleProperty":
      return r.f64();
    case "BoolProperty":
      return r.u8() !== 0;
    case "NameProperty":
    case "StrProperty":
    case "EnumProperty":
    case "ObjectProperty":
      return r.fstring();
    case "ByteProperty":
      // An enum byte is stored by name. So is, in Unreal Engine 4, one in a map or a set,
      // where the enum is not given.
      if (type.params.length === 0) return r.hasShortTags ? r.fstring() : r.u8();
      return type.params[0].name !== "None" ? r.fstring() : r.u8();
    case "SoftObjectProperty": {
      if (r.hasShortTags) return [r.fstring(), r.fstring()].filter(Boolean).join("/");
      const parts = [r.fstring(), r.fstring(), r.fstring()];
      return parts.filter(Boolean).join("/");
    }
    case "StructProperty": {
      const struct = type.params[0]?.name ?? "";
      if (struct === "DateTime") return r.i64();
      const nativeStructs = r.hasShortTags ? SHORT_NATIVE_STRUCTS : NATIVE_STRUCTS;
      if (struct in nativeStructs) {
        r.take(nativeStructs[struct]);
        return undefined;
      }
      return readProps(r);
    }
    case "ArrayProperty":
    case "SetProperty": {
      if (type.name === "SetProperty") r.i32(); // removed entries
      const inner = type.params[0];
      if (!inner) throw new Error("GVAS array without an item type");
      const count = r.count();
      if (inner.name === "ByteProperty" && inner.params.length === 0 && (type.name === "ArrayProperty" || !r.hasShortTags)) return r.take(count);
      if (r.hasShortTags && inner.name === "StructProperty" && type.name === "ArrayProperty") return readShortTagStructs(r, count);
      const items: GvasValue[] = [];
      for (let i = 0; i < count; i++) items.push(readValue(r, inner));
      return items;
    }
    case "MapProperty": {
      const [keyType, valueType] = type.params;
      if (!keyType || !valueType) throw new Error("GVAS map without types");
      const removed = r.count();
      for (let i = 0; i < removed; i++) readValue(r, keyType);
      const count = r.count();
      const entries: GvasValue[] = [];
      for (let i = 0; i < count; i++) entries.push([readValue(r, keyType), readValue(r, valueType)]);
      return entries;
    }
    default:
      throw new Error(`GVAS type not read: ${type.name}`);
  }
}
