/**
 * Reader for Larian's binary resources (LSOF, `.lsf`): trees of named nodes with typed
 * attributes. Values are only decoded when asked for, as a save holds hundreds of thousands
 * of them. See docs/baldurs-gate-3.md#resources.
 */
import { lz4Block, lz4Frame } from "../lz4";
import { zstdDecompress } from "../zstd";
import { viewOf } from "./package";

const SIGNATURE = 0x464f534c; // "LSOF"
const MIN_VERSION = 5;
const MAX_VERSION = 7;
/** From this version on, there is a section of keys: its sizes come second, its bytes last. */
const KEYS_VERSION = 6;
const SIZES_AT = 16;
const METHOD_MASK = 15;
/** Nodes and attributes hold the place of the next one, on 16 bytes; on 12 otherwise. */
const LINKED_LAYOUT = 1;
const NONE = -1;

/** Types of attributes, by the number the format gives them. */
const NUMBER_TYPES = new Map<number, (view: DataView, at: number) => number>([
  [1, (v, at) => v.getUint8(at)],
  [2, (v, at) => v.getInt16(at, true)],
  [3, (v, at) => v.getUint16(at, true)],
  [4, (v, at) => v.getInt32(at, true)],
  [5, (v, at) => v.getUint32(at, true)],
  [6, (v, at) => v.getFloat32(at, true)],
  [7, (v, at) => v.getFloat64(at, true)],
  [24, (v, at) => Number(v.getBigUint64(at, true))],
  [26, (v, at) => Number(v.getBigInt64(at, true))],
  [27, (v, at) => v.getInt8(at)],
  [32, (v, at) => Number(v.getBigInt64(at, true))],
]);
const TEXT_TYPES = new Set([20, 21, 22, 23, 29, 30]);
const BOOL_TYPE = 19;
/** The second kind is followed by the values that fill the text in: they are not read. */
const TRANSLATED_TYPES = new Set([28, 33]);
const UUID_TYPE = 31;
/** Before the text id of a translated string: its version, and the length of the id. */
const TRANSLATED_HEADER = 6;
/** Order of the bytes of a UUID as it is written: its last eight are swapped two by two. */
const UUID_ORDER = [3, 2, 1, 0, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12, 15, 14];

const utf8 = new TextDecoder();

function unpack(bytes: Uint8Array, method: number, size: number, isFrame: boolean): Uint8Array {
  switch (method) {
    case 2:
      return isFrame ? lz4Frame(bytes, size) : lz4Block(bytes, size);
    case 3:
      return zstdDecompress(bytes, size);
    default:
      throw new Error(`Unknown compression ${method} in a resource`);
  }
}

/** The names are kept in lists, by the hash they share. */
function parseNames(bytes: Uint8Array): string[][] {
  if (bytes.length === 0) return [];
  const view = viewOf(bytes);
  let at = 4;
  return Array.from({ length: view.getUint32(0, true) }, () => {
    const chain = view.getUint16(at, true);
    at += 2;
    return Array.from({ length: chain }, () => {
      const length = view.getUint16(at, true);
      const name = utf8.decode(bytes.subarray(at + 2, at + 2 + length));
      at += 2 + length;
      return name;
    });
  });
}

interface Tree {
  names: string[][];
  nodeNames: Uint32Array;
  /** First child, then the next one of the same parent; -1 for none. */
  firstChild: Int32Array;
  nextSibling: Int32Array;
  firstAttribute: Int32Array;
  attributeNames: Uint32Array;
  /** Low 6 bits: the type; the others, the length of the value. */
  attributeTypes: Uint32Array;
  nextAttribute: Int32Array;
  valueOffsets: Float64Array;
  values: Uint8Array;
  view: DataView;
}

export class LsfNode {
  constructor(
    private readonly tree: Tree,
    private readonly index: number,
  ) {}

  get name(): string {
    return nameOf(this.tree, this.tree.nodeNames[this.index]);
  }

  /** The nodes under this one, only those of this name when it is given. */
  children(name?: string): LsfNode[] {
    const found: LsfNode[] = [];
    for (let i = this.tree.firstChild[this.index]; i !== NONE; i = this.tree.nextSibling[i]) {
      const node = new LsfNode(this.tree, i);
      if (name === undefined || node.name === name) found.push(node);
    }
    return found;
  }

  child(name: string): LsfNode | undefined {
    return this.children(name)[0];
  }

  /** Undefined when the node has no such attribute; one of another type is an error. */
  number(name: string): number | undefined {
    return this.value(name, (type, at) => NUMBER_TYPES.get(type)?.(this.tree.view, at));
  }

  flag(name: string): boolean | undefined {
    return this.value(name, (type, at) => (type === BOOL_TYPE ? this.tree.view.getUint8(at) !== 0 : undefined));
  }

  /** A plain text or a UUID. */
  text(name: string): string | undefined {
    return this.value(name, (type, at, length) => {
      if (type === UUID_TYPE) return uuidAt(this.tree.values, at);
      return TEXT_TYPES.has(type) ? textAt(this.tree.values, at, length) : undefined;
    });
  }

  /** The id of a text of the game. */
  handle(name: string): string | undefined {
    return this.value(name, (type, at) =>
      TRANSLATED_TYPES.has(type)
        ? textAt(this.tree.values, at + TRANSLATED_HEADER, this.tree.view.getInt32(at + 2, true))
        : undefined,
    );
  }

  private value<T>(name: string, read: (type: number, at: number, length: number) => T | undefined): T | undefined {
    const { firstAttribute, nextAttribute, attributeNames, attributeTypes, valueOffsets } = this.tree;
    for (let i = firstAttribute[this.index]; i !== NONE; i = nextAttribute[i]) {
      if (nameOf(this.tree, attributeNames[i]) !== name) continue;
      const type = attributeTypes[i] & 63;
      const value = read(type, valueOffsets[i], attributeTypes[i] >>> 6);
      if (value === undefined) throw new Error(`Attribute ${name} of an unexpected type ${type}`);
      return value;
    }
    return undefined;
  }
}

/** High half: which list of names; low half: which name in it. */
function nameOf({ names }: Tree, id: number): string {
  const name = names[id >>> 16]?.[id & 0xffff];
  if (name === undefined) throw new Error("Unknown name in a resource");
  return name;
}

function textAt(values: Uint8Array, at: number, length: number): string {
  if (length < 0 || at + length > values.length) throw new Error("Resource value cut short");
  let end = at + length;
  while (end > at && values[end - 1] === 0) end--;
  return utf8.decode(values.subarray(at, end));
}

function uuidAt(values: Uint8Array, at: number): string {
  if (at + 16 > values.length) throw new Error("Resource value cut short");
  const hex = UUID_ORDER.map((i) => values[at + i].toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/** A link to a node or an attribute further on: anything else would turn in circles. */
function checkedLink(value: number, after: number, count: number): number {
  if (value !== NONE && (value <= after || value >= count)) throw new Error("Malformed links in a resource");
  return value;
}

/** The nodes at the top of the resource. */
export function parseLsf(bytes: Uint8Array): LsfNode[] {
  const header = viewOf(bytes);
  if (header.getUint32(0, true) !== SIGNATURE) throw new Error("Not a Larian resource");
  const version = header.getUint32(4, true);
  if (version < MIN_VERSION || version > MAX_VERSION) throw new Error(`Resource version ${version} is not read`);
  const sectionCount = version >= KEYS_VERSION ? 5 : 4;
  const flagsAt = SIZES_AT + sectionCount * 8;
  const method = bytes[flagsAt] & METHOD_MASK;
  const isLinked = header.getUint32(flagsAt + 4, true) === LINKED_LAYOUT;
  let at = flagsAt + 8;
  // The keys are not needed, so they are not read.
  const stored = Array.from({ length: sectionCount }, (_, i) => SIZES_AT + i * 8);
  if (version >= KEYS_VERSION) stored.splice(1, 1);
  const [names, nodes, attributes, values] = stored.map((sizesAt, i) => {
    const size = header.getUint32(sizesAt, true);
    const packedSize = header.getUint32(sizesAt + 4, true);
    const length = packedSize || size;
    if (at + length > bytes.length) throw new Error("Resource cut short");
    const packed = bytes.subarray(at, at + length);
    at += length;
    return packedSize === 0 ? packed : unpack(packed, method, size, i > 0);
  });
  return parseTree(parseNames(names), nodes, attributes, values, isLinked);
}

function parseTree(names: string[][], nodes: Uint8Array, attributes: Uint8Array, values: Uint8Array, isLinked: boolean): LsfNode[] {
  const recordSize = isLinked ? 16 : 12;
  const nodeCount = nodes.length / recordSize;
  const attributeCount = attributes.length / recordSize;
  if (!Number.isInteger(nodeCount) || !Number.isInteger(attributeCount)) throw new Error("Malformed resource tables");
  const tree: Tree = {
    names,
    nodeNames: new Uint32Array(nodeCount),
    firstChild: new Int32Array(nodeCount).fill(NONE),
    nextSibling: new Int32Array(nodeCount).fill(NONE),
    firstAttribute: new Int32Array(nodeCount).fill(NONE),
    attributeNames: new Uint32Array(attributeCount),
    attributeTypes: new Uint32Array(attributeCount),
    nextAttribute: new Int32Array(attributeCount).fill(NONE),
    valueOffsets: new Float64Array(attributeCount),
    values,
    view: viewOf(values),
  };
  const roots = readNodes(tree, viewOf(nodes), nodeCount, isLinked);
  if (isLinked) readLinkedAttributes(tree, viewOf(attributes), attributeCount);
  else readGroupedAttributes(tree, viewOf(attributes), attributeCount);
  return roots.map((i) => new LsfNode(tree, i));
}

/**
 * Fills the nodes; the parents come before their children. Returns those at the top. The place of
 * the next sibling, when it is there, says nothing more than the parents, which cannot turn in circles.
 */
function readNodes(tree: Tree, view: DataView, count: number, isLinked: boolean): number[] {
  const roots: number[] = [];
  const lastChild = new Int32Array(count).fill(NONE);
  for (let i = 0; i < count; i++) {
    const at = i * (isLinked ? 16 : 12);
    tree.nodeNames[i] = view.getUint32(at, true);
    const parent = view.getInt32(at + (isLinked ? 4 : 8), true);
    tree.firstAttribute[i] = checkedLink(view.getInt32(at + (isLinked ? 12 : 4), true), NONE, tree.attributeNames.length);
    if (parent < 0) roots.push(i);
    else if (parent >= i) throw new Error("Malformed links in a resource");
    else {
      if (lastChild[parent] === NONE) tree.firstChild[parent] = i;
      else tree.nextSibling[lastChild[parent]] = i;
      lastChild[parent] = i;
    }
  }
  return roots;
}

function readLinkedAttributes(tree: Tree, view: DataView, count: number): void {
  for (let i = 0; i < count; i++) {
    const at = i * 16;
    tree.attributeNames[i] = view.getUint32(at, true);
    tree.attributeTypes[i] = view.getUint32(at + 4, true);
    tree.nextAttribute[i] = checkedLink(view.getInt32(at + 8, true), i, count);
    tree.valueOffsets[i] = view.getUint32(at + 12, true);
  }
}

/**
 * Without links, the attributes of a node share a number, which is not always the node's: the
 * node gives the first one, and the number leads to the next ones. The values follow each other.
 */
function readGroupedAttributes(tree: Tree, view: DataView, count: number): void {
  const lastOfGroup = new Map<number, number>();
  let offset = 0;
  for (let i = 0; i < count; i++) {
    const at = i * 12;
    tree.attributeNames[i] = view.getUint32(at, true);
    tree.attributeTypes[i] = view.getUint32(at + 4, true);
    tree.valueOffsets[i] = offset;
    offset += tree.attributeTypes[i] >>> 6;
    const group = view.getInt32(at + 8, true);
    const last = lastOfGroup.get(group);
    if (last !== undefined) tree.nextAttribute[last] = i;
    lastOfGroup.set(group, i);
  }
}
