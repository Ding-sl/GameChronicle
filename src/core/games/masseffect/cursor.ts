/** Little-endian reader for BioWare's save and package files. */

/** No list or string of these files comes near it: a larger count means a wrong layout. */
const MAX_COUNT = 1 << 20;

const latin1 = new TextDecoder("latin1");
const utf16 = new TextDecoder("utf-16le");

export class Cursor {
  private readonly view: DataView;
  constructor(
    readonly bytes: Uint8Array,
    public pos = 0,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /** Moves past `n` bytes and returns where they start. */
  skip(n: number): number {
    if (n < 0 || this.pos + n > this.bytes.length) throw new Error(`Mass Effect file read past the end at ${this.pos}`);
    const at = this.pos;
    this.pos += n;
    return at;
  }
  u8(): number {
    return this.bytes[this.skip(1)];
  }
  u16(): number {
    return this.view.getUint16(this.skip(2), true);
  }
  i16(): number {
    return this.view.getInt16(this.skip(2), true);
  }
  i32(): number {
    return this.view.getInt32(this.skip(4), true);
  }
  u32(): number {
    return this.view.getUint32(this.skip(4), true);
  }
  f32(): number {
    return this.view.getFloat32(this.skip(4), true);
  }
  /** Booleans take 4 bytes; any other value means the layout is not the expected one. */
  bool(): boolean {
    const value = this.u32();
    if (value > 1) throw new Error(`Mass Effect file: boolean expected at ${this.pos - 4}`);
    return value === 1;
  }
  /** Length with the terminator; negative for UTF-16. */
  string(): string {
    const n = this.i32();
    if (Math.abs(n) > MAX_COUNT) throw new Error(`Mass Effect file: string too long at ${this.pos - 4}`);
    const size = n < 0 ? -n * 2 : n;
    const at = this.skip(size);
    return (n < 0 ? utf16 : latin1).decode(this.bytes.subarray(at, at + size)).replace(/\0+$/, "");
  }
  strings(count: number): void {
    for (let i = 0; i < count; i++) this.string();
  }
  count(): number {
    const n = this.u32();
    if (n > MAX_COUNT) throw new Error(`Mass Effect file: list too long at ${this.pos - 4}`);
    return n;
  }
  list<T>(read: () => T): T[] {
    const n = this.count();
    const items: T[] = [];
    for (let i = 0; i < n; i++) items.push(read());
    return items;
  }
  /** A list nothing is kept of. */
  skipList(skipItem: () => void): void {
    const n = this.count();
    for (let i = 0; i < n; i++) skipItem();
  }
}
