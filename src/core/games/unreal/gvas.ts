/**
 * Reader for Unreal Engine 5 save files (GVAS): save version 3, property tags with complete
 * type names (UE 5.4 and later). Only reads. See docs/unreal-engine.md.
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
  const r = new Reader(bytes);
  if (new TextDecoder("latin1").decode(r.take(4)) !== MAGIC) throw new Error("Not a GVAS save");
  const saveVersion = r.i32();
  r.i32(); // UE4 package version
  if (saveVersion >= 3) r.i32(); // UE5 package version
  r.take(6); // engine version: major, minor, patch
  r.u32(); // changelist
  r.fstring(); // branch
  r.i32(); // custom version format
  const customVersions = r.count();
  r.take(customVersions * 20);
  const className = r.fstring();
  r.u8(); // flag written after the class name since UE 5.5
  const props = readProps(r);
  return { className, props, end: r.pos };
}

/** Tagged properties up to `None`. */
export function readProps(r: Reader): GvasProps {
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
      const value = new Reader(r.bytes, start, start + size);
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
      // An enum byte is stored by name.
      return type.params.length > 0 && type.params[0].name !== "None" ? r.fstring() : r.u8();
    case "SoftObjectProperty": {
      const parts = [r.fstring(), r.fstring(), r.fstring()];
      return parts.filter(Boolean).join("/");
    }
    case "StructProperty": {
      const struct = type.params[0]?.name ?? "";
      if (struct === "DateTime") return r.i64();
      if (struct in NATIVE_STRUCTS) {
        r.take(NATIVE_STRUCTS[struct]);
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
      if (inner.name === "ByteProperty" && inner.params.length === 0) return r.take(count);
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
