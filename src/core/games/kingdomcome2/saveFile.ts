/**
 * Kingdom Come: Deliverance II saves (`.whs`): an XML description, then the game's state in
 * zlib blocks. See docs/kingdom-come-2.md#saves.
 */
import { detached, parseXml, scanXml, type Attributes } from "../xml";
import { inflate } from "../zlib";

const MAGIC = 0xffffffff;
/** In place of a block's packed size: the block is stored as it is. */
const STORED_BLOCK = 0xffffffff;
const HEADER_START = 8;
const BLOCK_HEADER = 8;
const TRAILER_SIZE = 64;
/** Decompressed blocks are 32 KB; anything much larger is not one. */
const MAX_BLOCK = 1024 * 1024;
const MAX_HEADER = 1024 * 1024;
const SECONDS_PER_HOUR = 3600;
/** `UIDescription` is `kind|save|quest|objective|location|time|date|hours played|`. */
const DESCRIPTION_LOCATION = 4;
const DESCRIPTION_HOURS = 7;

const TREE_START = "<Roots>";
const TREE_END = "</Roots>";
/** The generic lines of the open world (greetings, fights, trade): no story, most of the tree. */
const GENERIC_BRANCH = "open_world";

const utf8 = new TextDecoder();
const latin1 = new TextDecoder("latin1");
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

export interface SaveHeader {
  realTimeMs: number;
  playtimeSec: number;
  /** Text key of the place (`location_…`), or of a mere kind of place (`ui_countryside`). */
  locationKey?: string;
}

/** Path of a node in the quest scripts, below the project's root: `trosecko/mysi1/…`. */
export type NodePath = string;

/** What a save says has happened. Times are those of a game clock, in milliseconds. */
export interface QuestTree {
  /** Dialogue sequences played, and when each was for the last time. */
  sequences: { dialog: NodePath; name: string; time: number }[];
  /** Journal entries received. */
  logs: { objective: NodePath; name: string; time: number }[];
}

export interface QuestOutcomes {
  completed: string[];
  failed: string[];
}

/** Bytes to read so that `parseHeader` has the whole description, mods included. */
export const HEADER_BYTES = 16 * 1024;

function headerEnd(bytes: Uint8Array): number {
  const view = viewOf(bytes);
  if (bytes.length < HEADER_START || view.getUint32(0, true) !== MAGIC) throw new Error("Not a Kingdom Come save");
  const length = view.getUint32(4, true);
  if (length > MAX_HEADER) throw new Error("Save description too long");
  return HEADER_START + length;
}

function requiredNumber(attributes: Attributes, name: string): number {
  const value = Number(attributes[name]);
  if (!attributes[name] || !Number.isFinite(value)) throw new Error(`Save description without ${name}`);
  return value;
}

/** `bytes`: the start of the file; the description's first element is enough. */
export function parseHeader(bytes: Uint8Array): SaveHeader {
  const xml = utf8.decode(bytes.subarray(HEADER_START, headerEnd(bytes)));
  // The rest (add-ons, mods) is not needed, and may be cut.
  const opening = /<C_SaveGameDescription(?:\s+[^\s=]+\s*=\s*"[^"]*")*\s*\/?>/.exec(xml)?.[0];
  if (!opening) throw new Error("Save description not read");
  const { attributes } = parseXml(opening.replace(/\/?>$/, "/>"));
  const parts = (attributes.UIDescription ?? "").split("|");
  const hours = Number.parseFloat(parts[DESCRIPTION_HOURS]);
  if (!Number.isFinite(hours)) throw new Error("Save description without playtime");
  return {
    realTimeMs: requiredNumber(attributes, "SaveTime") * 1000,
    playtimeSec: hours * SECONDS_PER_HOUR,
    locationKey: parts[DESCRIPTION_LOCATION] || undefined,
  };
}

/** The whole blocks held by `bytes`, from `at`; `next` is where the first missing one starts. */
function splitBlocks(bytes: Uint8Array, at: number, end: number) {
  const view = viewOf(bytes);
  const blocks: { data: Uint8Array; size: number; isStored: boolean }[] = [];
  while (at + BLOCK_HEADER <= end) {
    const packed = view.getUint32(at, true);
    const size = view.getUint32(at + 4, true);
    const isStored = packed === STORED_BLOCK;
    const length = isStored ? size : packed;
    if (size > MAX_BLOCK || length > MAX_BLOCK) throw new Error("Save block not read");
    if (at + BLOCK_HEADER + length > end) break;
    blocks.push({ data: bytes.subarray(at + BLOCK_HEADER, at + BLOCK_HEADER + length), size, isStored });
    at += BLOCK_HEADER + length;
  }
  return { blocks, next: at };
}

async function unpackBlocks(blocks: ReturnType<typeof splitBlocks>["blocks"]): Promise<Uint8Array> {
  const parts = await Promise.all(blocks.map((b) => (b.isStored ? b.data : inflate(b.data))));
  const out = new Uint8Array(blocks.reduce((sum, b) => sum + b.size, 0));
  let at = 0;
  parts.forEach((part, i) => {
    if (part.length !== blocks[i].size) throw new Error("Save block cut short");
    out.set(part, at);
    at += part.length;
  });
  return out;
}

/** The game's state, whole. */
export async function readState(file: Uint8Array): Promise<Uint8Array> {
  const end = file.length - TRAILER_SIZE;
  const { blocks, next } = splitBlocks(file, headerEnd(file), end);
  if (blocks.length === 0 || next !== end) throw new Error("Save cut short");
  return unpackBlocks(blocks);
}

function indexOfText(bytes: Uint8Array, text: string, from = 0): number {
  const wanted = new TextEncoder().encode(text);
  for (let at = bytes.indexOf(wanted[0], from); at !== -1; at = bytes.indexOf(wanted[0], at + 1)) {
    let k = 1;
    while (k < wanted.length && bytes[at + k] === wanted[k]) k++;
    if (k === wanted.length) return at;
  }
  return -1;
}

/** The XML tree of the quests in the state; null when `state` does not hold all of it. */
function treeXml(state: Uint8Array): string | null {
  const start = indexOfText(state, TREE_START);
  const end = start === -1 ? -1 : indexOfText(state, TREE_END, start);
  return end === -1 ? null : utf8.decode(state.subarray(start, end + TREE_END.length));
}

/** Gives the same string for the same text: the saves of a playthrough repeat their paths. */
export type Intern = (text: string) => string;

export function createIntern(): Intern {
  const known = new Map<string, string>();
  return (text) => {
    let own = known.get(text);
    if (own === undefined) known.set((own = detached(text)), own);
    return own;
  };
}

/**
 * The quest tree sits at the start of the state: `read` gives the first `length` bytes of
 * the file, or all of them when it is shorter.
 */
export async function readQuestTree(
  read: (length: number) => Promise<Uint8Array>,
  intern: Intern = createIntern(),
): Promise<QuestTree> {
  for (let length = 512 * 1024; ; length *= 4) {
    const bytes = await read(length);
    const isWhole = bytes.length < length;
    const { blocks } = splitBlocks(bytes, headerEnd(bytes), isWhole ? bytes.length - TRAILER_SIZE : bytes.length);
    const xml = treeXml(await unpackBlocks(blocks));
    if (xml !== null) return parseQuestTree(xml, intern);
    if (isWhole) throw new Error("Save without a quest tree");
  }
}

/** Names of nodes are written with an underscore before them. */
const nodeName = (tag: string) => tag.replace(/^_/, "");

/**
 * `<Roots><_Barbora><Nodes><_trosecko><Nodes>…`: the nodes of the quest scripts that have
 * something to remember. A dialogue holds `<Sequences><seq1 LastUsedTime="…"/>`, an
 * objective `<Logs><Started UpdateTime="…"/>`.
 */
export function parseQuestTree(xml: string, intern: Intern = createIntern()): QuestTree {
  const tree: QuestTree = { sequences: [], logs: [] };
  const stack: string[] = [];
  let list: { kind: "Sequences" | "Logs"; path: NodePath; depth: number } | null = null;
  // Roots, the project, then its Nodes: what comes below is the path.
  const pathOf = () => stack.slice(2).filter((tag) => tag !== "Nodes").map(nodeName).join("/");
  scanXml(xml, {
    open(tag, attributes) {
      if (list && stack.length === list.depth) {
        const time = Number(attributes()[list.kind === "Logs" ? "UpdateTime" : "LastUsedTime"]);
        if (Number.isFinite(time)) {
          if (list.kind === "Logs") tree.logs.push({ objective: list.path, name: intern(nodeName(tag)), time });
          else tree.sequences.push({ dialog: list.path, name: intern(nodeName(tag)), time });
        }
      }
      stack.push(tag);
      if (!list && (tag === "Sequences" || tag === "Logs")) {
        const path = pathOf().replace(/\/?(?:Sequences|Logs)$/, "");
        if (!path.startsWith(`${GENERIC_BRANCH}/`)) list = { kind: tag, path: intern(path), depth: stack.length };
      }
    },
    close() {
      stack.pop();
      if (list && stack.length < list.depth) list = null;
    },
  });
  return tree;
}

/**
 * A list among the player's statistics: name, 0, two bytes, u32 size, u32 count, then as
 * many zero-ended names. Empty when the save has none.
 */
function nameList(state: Uint8Array, name: string): string[] {
  const at = indexOfText(state, `${name}\0`);
  if (at === -1) return [];
  const start = at + name.length + 1 + 2;
  const view = viewOf(state);
  const size = view.getUint32(start, true);
  const count = view.getUint32(start + 4, true);
  const end = start + 4 + size;
  if (size < 4 || end > state.length) throw new Error(`Save list not read: ${name}`);
  const names = latin1.decode(state.subarray(start + 8, end)).split("\0").slice(0, count);
  if (names.length !== count) throw new Error(`Save list not read: ${name}`);
  return names;
}

export function readOutcomes(state: Uint8Array): QuestOutcomes {
  return { completed: nameList(state, "UniqueQuestsCompleted"), failed: nameList(state, "UniqueQuestsFailed") };
}
