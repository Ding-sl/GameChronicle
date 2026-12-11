/**
 * Mass Effect's talk tables: every text of a game in one language, Huffman-coded, under a
 * number. Mass Effect 2 and 3 keep them in `.tlk` files, Mass Effect 1 in an object of a
 * package. Texts are decoded when asked for. See docs/mass-effect.md.
 */
import { Cursor } from "./cursor";

/** The text under a number; undefined when the table has none. */
export type TalkTable = (id: number) => string | undefined;

const bitAt = (bytes: Uint8Array, bit: number) => (bytes[bit >>> 3] >>> (bit & 7)) & 1;

/** Remembers the texts already decoded. */
function cached(decode: TalkTable): TalkTable {
  const texts = new Map<number, string | undefined>();
  return (id) => {
    if (!texts.has(id)) texts.set(id, decode(id));
    return texts.get(id);
  };
}

/** A `.tlk` file. Some texts have a variant for a female Shepard. */
export function readTalkFile(bytes: Uint8Array, isFemale: boolean): TalkTable {
  const c = new Cursor(bytes);
  c.skip(3 * 4); // magic, versions
  const maleCount = c.count();
  const femaleCount = c.count();
  const nodeCount = c.count();
  c.i32(); // size of the texts
  const offsets = new Map<number, number>();
  const readOffsets = (count: number, isKept: boolean) => {
    for (let i = 0; i < count; i++) {
      const id = c.i32();
      const offset = c.i32();
      if (isKept && offset >= 0) offsets.set(id, offset);
    }
  };
  readOffsets(maleCount, true);
  readOffsets(femaleCount, isFemale);
  const nodes = Array.from({ length: nodeCount }, () => [c.i32(), c.i32()] as const);
  const data = bytes.subarray(c.pos);

  return cached((id) => {
    const start = offsets.get(id);
    if (start === undefined) return undefined;
    let text = "";
    let node = nodes[0];
    for (let bit = start; bit < data.length * 8 && node; bit++) {
      const next = node[bitAt(data, bit)];
      if (next >= 0) {
        node = nodes[next];
        continue;
      }
      // A leaf: the character, as the opposite of its code, less one.
      const code = (0xffff - next) & 0xffff;
      if (code === 0) break;
      text += String.fromCharCode(code);
      node = nodes[0];
    }
    return text;
  });
}

/** The binary part of a Mass Effect 1 `BioTlkFile`. */
export function readTalkObject(bytes: Uint8Array): TalkTable {
  const c = new Cursor(bytes);
  const indexes = new Map<number, number>();
  for (let left = c.count(); left > 0; left--) {
    const id = c.i32();
    const flags = c.i32();
    const index = c.i32();
    if (flags === 1) indexes.set(id, index);
  }
  const nodes = c.list(() => {
    if (c.u8() !== 0) return { char: String.fromCharCode(c.u16()), next: [0, 0] };
    const right = c.i16();
    const left = c.i16();
    return { char: null, next: [left, right] };
  });
  // Every text would be that character, without an end.
  if (nodes.length > 0 && nodes[0].char !== null) throw new Error("Mass Effect texts: the tree starts with a leaf");
  // Each text: its length, the size of its bits in bytes, its bits.
  const starts: number[] = [];
  c.i32(); // text count
  while (c.pos + 8 <= bytes.length) {
    c.i32(); // length
    const size = c.i32();
    starts.push(c.pos);
    c.skip(size);
  }

  return cached((id) => {
    const start = starts[indexes.get(id) ?? -1];
    if (start === undefined) return undefined;
    let text = "";
    let node = nodes[0];
    let bit = start * 8;
    while (node) {
      if (node.char === null) {
        if (bit >= bytes.length * 8) break;
        node = nodes[node.next[bitAt(bytes, bit++)]];
      } else {
        if (node.char === "\0") break;
        text += node.char;
        node = nodes[0];
      }
    }
    return text;
  });
}
