/**
 * Mortal Shell II's dialogues: graphs of nodes that hold a line, lead to other nodes and
 * record story tags. A save only keeps the tags: a line counts as heard when no path
 * through the dialogue that records the tag goes without it. See docs/mortal-shell-2.md.
 */
import { Reader } from "../unreal/gvas";
import { findTexts, nameAt, readTextAt, type GamePackage, type TextRef } from "./package";

/** Every node ends with these bytes. */
const NODE_END = [0, 0, 0, 0, 5, 0];
const NODE_GUID_SIZE = 16;
/** A link to another node: this header, then the target's number (absent for node 0). */
const LINK_HEADER = [0x80, 0x0f];
const LINK_WITH_TARGET = 0x14;
const LINK_TO_FIRST = 0x15;
const MAX_LINKS = 64;
/** An event of a node: this header (with or without a participant), the kind, the object. */
const EVENT_HEADER = [0x80, 0x13];
const EVENT_PLAIN = 0xfd;
const EVENT_WITH_PARTICIPANT = 0xfc;
const PARTICIPANT_SIZE = 8;
const EVENT_CUSTOM = 9;
/** After the header: whether the event has an object, or none was chosen and nothing is written of it. */
const EVENT_WITH_OBJECT = 0;
const EVENT_WITHOUT_OBJECT = 1;
/** The forms a condition of a node takes: how it starts, and its size. */
const CONDITION_FORMS: { header: number[]; size: number }[] = [
  { header: [0x80, 0x1f, 0xfd, 0x27, 0x0b], size: 11 },
  { header: [0x80, 0x1f, 0xfc, 0x27, 0x01, 0x0b], size: 12 },
  { header: [0x80, 0x1f, 0xfd, 0x26, 0x0b], size: 15 },
  { header: [0x80, 0x1f, 0xf9, 0x27, 0x0b], size: 19 }, // with a participant
  { header: [0x80, 0x1f, 0xfd, 0x06, 0x0b], size: 31 }, // on another node, by its GUID
];
const MAX_CONDITIONS = 20;

const NODE_NAME = /^(DlgNode_(Start|End|Speech|Selector|Proxy)_|Dialogue_\w*Node_)/;
const START_NODE = /^DlgNode_Start_/;
const END_NODE = /^DlgNode_End_/;
const PROXY_NODE = /^DlgNode_Proxy_/;
const TAG_EVENT = /^BP_DE_Add(Narrative|Gameplay)Tag_C/;
const NPC_TABLE = "ST_Core_NpcNames";
const SHELL_TABLE = "ST_Core_Shells";
const SPEAKER_TABLES = new Set([NPC_TABLE, SHELL_TABLE]);
/** Labels of the button that goes on to the next line. */
const BUTTON_TABLE = "ST_Core_Misc";
const PLAYER = "Player";
const UNKNOWN = "Unknown";

export interface DialogueNode {
  line?: TextRef;
  /** The speaker's name as the game shows it. */
  speaker?: TextRef;
  /** The game's internal, English name of who speaks; absent when it does not say. */
  owner?: string;
  /** Said by the shell the player wears. */
  isPlayer: boolean;
  /** Positions of the nodes that may follow. */
  next: number[];
  /** Story tags it records. */
  tags: string[];
}

export interface Dialogue {
  /** The asset's name (`Dlg_Gorf_Greeting_01`). */
  id: string;
  /** Positions of the nodes it may start with. */
  starts: number[];
  nodes: DialogueNode[];
}

const startsWith = (data: Uint8Array, at: number, bytes: number[]) => bytes.every((b, i) => data[at + i] === b);
const i32 = (data: Uint8Array, at: number) => new Reader(data, at).i32();

/** The links at a position up to `end`; null when anything else is there. */
function readLinks(data: Uint8Array, at: number, end: number, names: string[]): number[] | null {
  const count = i32(data, at);
  if (count < 1 || count > MAX_LINKS) return null;
  const targets: number[] = [];
  let p = at + 4;
  for (let i = 0; i < count; i++) {
    if (!startsWith(data, p, LINK_HEADER)) return null;
    const form = data[p + 2];
    if (form !== LINK_WITH_TARGET && form !== LINK_TO_FIRST) return null;
    p += 3;
    if (form === LINK_WITH_TARGET) {
      if (p + 4 > end) return null;
      targets.push(i32(data, p));
      p += 4;
    } else {
      targets.push(0);
    }
    // No condition, a boolean, the label of the button, no argument for it.
    if (p + 5 > end || i32(data, p) !== 0 || data[p + 4] > 1) return null;
    const label = readTextAt(data, p + 5, names);
    if (!label || label.end + 4 > end || i32(data, label.end) !== 0) return null;
    p = label.end + 4;
  }
  return p === end ? targets : null;
}

/** Where a node leads: the last thing in its data. `at`: where the links start. */
function linksOf(data: Uint8Array, names: string[], nodeCount: number): { at: number; targets: number[] } {
  const end = data.length - NODE_END.length;
  if (end < 0 || !startsWith(data, end, NODE_END)) throw new Error("Dialogue node with an unknown ending");
  let hasLink = false;
  for (let at = 0; at + 7 <= end; at++) {
    if (!startsWith(data, at + 4, LINK_HEADER)) continue;
    hasLink ||= data[at + 6] === LINK_WITH_TARGET || data[at + 6] === LINK_TO_FIRST;
    const targets = readLinks(data, at, end, names);
    if (!targets) continue;
    if (targets.some((t) => t < 0 || t >= nodeCount)) throw new Error("Dialogue link to a missing node");
    return { at, targets };
  }
  if (hasLink) throw new Error("Dialogue links not read");
  return { at: end, targets: [] };
}

/**
 * A node that only leads elsewhere: the target is its first property. Its data starts with
 * headers of two bytes (properties skipped and flags, then how many follow), then one byte
 * that marks the properties left at zero, when a header says there are some.
 */
function proxyTarget(data: Uint8Array, nodeCount: number): number {
  const isSkipping = (data[0] & 0x7f) !== 0;
  if (isSkipping) throw new Error("Dialogue redirection not read");
  const isMarked = (data[0] & 0x80) !== 0;
  let hasMarks = isMarked;
  let at = 0;
  while ((data[at + 1] & 0x01) === 0) {
    at += 2;
    if (at + 2 > data.length) throw new Error("Dialogue redirection not read");
    hasMarks ||= (data[at] & 0x80) !== 0;
  }
  at += 2;
  const isZero = isMarked && (data[at] & 0x01) !== 0;
  const target = isZero ? 0 : i32(data, hasMarks ? at + 1 : at);
  if (target < 0 || target >= nodeCount) throw new Error("Dialogue redirection to a missing node");
  return target;
}

/** The event at a position: the object of the package it calls, by its position, and its size; null when there is none. */
function eventAt(data: Uint8Array, at: number): { object?: number; size: number } | null {
  const form = data[at + 2];
  if (!startsWith(data, at, EVENT_HEADER) || (form !== EVENT_PLAIN && form !== EVENT_WITH_PARTICIPANT)) return null;
  const kindAt = at + 4 + (form === EVENT_WITH_PARTICIPANT ? PARTICIPANT_SIZE : 0);
  if (data[kindAt] !== EVENT_CUSTOM) return null;
  const size = kindAt + 1 - at;
  if (data[at + 3] === EVENT_WITHOUT_OBJECT) return { size };
  if (data[at + 3] !== EVENT_WITH_OBJECT || kindAt + 5 > data.length) return null;
  return { object: i32(data, kindAt + 1) - 1, size: size + 4 };
}

/** The objects of the package a node's events call, by their position. */
function eventObjects(data: Uint8Array): number[] {
  const objects: number[] = [];
  for (let at = 0; at < data.length; at++) {
    const object = eventAt(data, at)?.object;
    if (object !== undefined) objects.push(object);
  }
  return objects;
}

/** The tag an event records: a header, then the tag's own, then its name. */
function recordedTag(data: Uint8Array, names: string[]): string {
  const at = data[0] & 0x80 ? 3 : 2;
  const tag = startsWith(data, at, [0x00, 0x03]) ? nameAt(data, at + 2, names) : undefined;
  if (!tag) throw new Error("Dialogue event not read");
  return tag;
}

/** Whether only events are left between a position and `end`. */
function isEvents(data: Uint8Array, at: number, end: number): boolean {
  if (at + 4 > end) return false;
  let left = i32(data, at);
  if (left < 1) return false;
  let p = at + 4;
  for (; left > 0; left--) {
    const event = eventAt(data, p);
    if (!event) return false;
    p += event.size;
  }
  return p === end;
}

/** Whether conditions, an option and events, each optional, fill the data between a position and `end`. */
function isNodeSettings(data: Uint8Array, at: number, end: number): boolean {
  const conditionSize = (from: number) => CONDITION_FORMS.find((f) => startsWith(data, from, f.header))?.size;
  let p = at;
  if (conditionSize(p + 4) !== undefined) {
    const count = i32(data, p);
    if (count < 1 || count > MAX_CONDITIONS) return false;
    p += 4;
    for (let i = 0; i < count; i++) {
      const size = conditionSize(p);
      if (size === undefined || p + size > end) return false;
      p += size;
    }
  }
  if (p === end || isEvents(data, p, end)) return true;
  return data[p] !== 0 && (p + 1 === end || isEvents(data, p + 1, end));
}

/** Who says a node's line: the first name followed by its settings, after its texts; events may hold others. */
function ownerOf(data: Uint8Array, from: number, end: number, names: string[]): string | undefined {
  for (let at = from; at + 8 <= end; at++) {
    const name = isNodeSettings(data, at + 8, end) ? nameAt(data, at, names) : undefined;
    if (name) return name === UNKNOWN ? undefined : name;
  }
  return undefined;
}

/** The nodes the dialogue starts with, then the others: two lists of objects one after the other. */
function nodeLists(root: Uint8Array, isStart: (object: number) => boolean, isNode: (object: number) => boolean) {
  const list = (at: number, isKept: (object: number) => boolean): number[] | null => {
    if (at + 4 > root.length) return null;
    const count = i32(root, at);
    if (count < 1 || at + 4 + count * 4 > root.length) return null;
    const objects: number[] = [];
    for (let i = 0; i < count; i++) {
      const object = i32(root, at + 4 + i * 4) - 1;
      if (!isKept(object) || objects.includes(object)) return null;
      objects.push(object);
    }
    return objects;
  };
  for (let at = 0; at + 8 <= root.length; at++) {
    const starts = list(at, isStart);
    const others = starts && list(at + 4 + starts.length * 4, isNode);
    if (starts && others) return { starts, others };
  }
  throw new Error("Dialogue without its list of nodes");
}

/** Throws when part of the graph is not understood: a missing link would make lines look certain. */
export function readDialogue(id: string, { names, exports }: GamePackage): Dialogue {
  const root = exports.findIndex((e) => e.outer === undefined);
  if (root < 0) throw new Error("Dialogue without a root");
  const isOwn = (object: number) => exports[object]?.outer === root && NODE_NAME.test(exports[object].name);
  const isStart = (object: number) => isOwn(object) && START_NODE.test(exports[object].name);
  const { starts, others } = nodeLists(exports[root].data, isStart, (o) => isOwn(o) && !isStart(o));

  const nodes = [...others, ...starts].map((object): DialogueNode => {
    const { name, data } = exports[object];
    const events = eventObjects(data).flatMap((o) => (exports[o] && TAG_EVENT.test(exports[o].name) ? [exports[o]] : []));
    const tags = events.map((e) => recordedTag(e.data, names));
    if (END_NODE.test(name)) return { isPlayer: false, next: [], tags };
    if (PROXY_NODE.test(name)) return { isPlayer: false, next: [proxyTarget(data, others.length)], tags };
    const links = linksOf(data, names, others.length);
    const texts = findTexts(data, names, links.at);
    const line = texts.find((t) => !SPEAKER_TABLES.has(t.table) && t.table !== BUTTON_TABLE);
    const speaker = texts.find((t) => SPEAKER_TABLES.has(t.table));
    const owner = line && ownerOf(data, texts[texts.length - 1].end, links.at - NODE_GUID_SIZE, names);
    // A shell's name in someone else's node: the shell answers them.
    const isPlayer =
      owner === PLAYER || (owner !== undefined && speaker?.table === SHELL_TABLE && speaker.key !== owner);
    return {
      line,
      speaker,
      owner: isPlayer ? undefined : owner,
      isPlayer,
      next: links.targets,
      tags,
    };
  });
  return { id, starts: starts.map((_, i) => others.length + i), nodes };
}

/** Steps from the start to each node that can be reached without going through `avoided`. */
function distances(dialogue: Dialogue, from: number[], avoided?: number): Map<number, number> {
  const steps = new Map<number, number>();
  const queue = from.filter((n) => n !== avoided);
  for (const n of queue) steps.set(n, 0);
  for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
    for (const next of dialogue.nodes[n].next) {
      if (next === avoided || steps.has(next)) continue;
      steps.set(next, steps.get(n)! + 1);
      queue.push(next);
    }
  }
  return steps;
}

/**
 * The nodes gone through for certain once `tag` is recorded: those that every path from a
 * start to an end through one of the tag's nodes contains. In the order they come.
 */
export function certainNodes(dialogue: Dialogue, tag: string): DialogueNode[] {
  const recording = dialogue.nodes.flatMap((node, i) => (node.tags.includes(tag) ? [i] : []));
  const isPossible = (avoided?: number) => {
    const reached = distances(dialogue, dialogue.starts, avoided);
    return recording.some(
      (n) => reached.has(n) && [...distances(dialogue, [n], avoided).keys()].some((m) => dialogue.nodes[m].next.length === 0),
    );
  };
  if (!isPossible()) return [];
  const steps = distances(dialogue, dialogue.starts);
  const certain = [...steps.keys()].filter((n) => !isPossible(n));
  // A line after the tag may have a shorter way to it that the player did not take: it comes
  // after those that lead to the tag, whatever its distance from the start.
  const leadsToTag = (n: number) => {
    const reached = distances(dialogue, dialogue.starts, n);
    return !recording.some((r) => reached.has(r));
  };
  const stepsAfter = distances(dialogue, recording);
  const inOrder = (nodes: number[], by: Map<number, number>) => nodes.sort((a, b) => (by.get(a) ?? 0) - (by.get(b) ?? 0));
  return [
    ...inOrder(certain.filter(leadsToTag), steps),
    ...inOrder(certain.filter((n) => !leadsToTag(n)), stepsAfter),
  ].map((n) => dialogue.nodes[n]);
}
