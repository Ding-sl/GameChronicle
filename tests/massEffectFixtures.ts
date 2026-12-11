/** Builders for Mass Effect Legendary Edition files: saves, packages, talk tables. */
import { deflateSync } from "node:zlib";
import type { Io } from "../src/core/io";
import { text, u16, u32 } from "./skyrimFixtures";

const f32 = (n: number) => [...new Uint8Array(new Float32Array([n]).buffer)];
/** Length with the terminator, as the games write them. */
const str = (s: string) => (s === "" ? u32(0) : [...u32(s.length + 1), ...text(s), 0]);
const zeros = (n: number) => new Array<number>(n).fill(0);
const list = (items: number[][]) => [...u32(items.length), ...items.flat()];
const emptyStrings = (n: number) => zeros(4 * n);
const emptyLists = (n: number) => zeros(4 * n);

/** The numbers from `from` to `to`, `to` excluded. */
export const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

// Saves

export interface SaveFixture {
  date: [year: number, month: number, day: number, hour: number, minute: number];
  playtimeSec: number;
  level?: number;
  name?: string;
  isFemale?: boolean;
  map: string;
  flags?: number[];
  ints?: Record<number, number>;
  /** Tasks reached, and the goal under way for Mass Effect 3. */
  quests?: Record<number, { tasks: number[]; goal?: number }>;
  careerId?: string;
  importedFlags?: number[];
}

const date = ([year, month, day, hour, minute]: SaveFixture["date"]) => [
  ...u32((hour * 60 + minute) * 60),
  ...u32(day),
  ...u32(month),
  ...u32(year),
];

function plot(game: number, flags: number[] = [], ints: Record<number, number> = {}): number[] {
  const words = zeros(Math.floor(Math.max(0, ...flags) / 32) + 1);
  for (const id of flags) words[id >>> 5] |= 1 << (id & 31);
  const entries = Object.entries(ints).map(([id, value]) => [Number(id), value]);
  const last = Math.max(-1, ...entries.map(([id]) => id));
  const counters =
    game === 3
      ? list(entries.map(([id, value]) => [...u32(id), ...u32(value)]))
      : list(range(0, last + 1).map((id) => u32(ints[id] ?? 0)));
  return [...list(words.map(u32)), ...counters, ...emptyLists(1)];
}

function journal(game: number, quests: SaveFixture["quests"] = {}): number[] {
  const entries = Object.values(quests).map(({ tasks, goal }) => [
    ...u32(0),
    ...u32(1),
    ...(game === 3 ? u32(goal ?? 0) : []),
    ...list(tasks.map(u32)),
  ]);
  return [...u32(0), ...list(entries), ...list(Object.keys(quests).map((id) => u32(Number(id))))];
}

const CODEX = emptyLists(2);

function header(game: 2 | 3, f: SaveFixture): number[] {
  return [
    ...u32(game === 2 ? 30 : 59),
    ...str(""),
    ...f32(f.playtimeSec),
    ...u32(0),
    ...str(f.map),
    ...(game === 3 ? str("a name") : []),
    ...zeros(5),
    ...date(f.date),
    ...zeros(28),
    ...emptyLists(3 + (game - 1) + 1),
  ];
}

const gender = (f: SaveFixture) => u32(f.isFemale ? 1 : 0);
/** Level to notoriety: a colonist, war hero. */
const person = (f: SaveFixture) => [...u32(f.level ?? 1), ...f32(0), ...str(f.name ?? "Brynja"), ...u32(0), 2, 2];
const APPEARANCE = [...zeros(1 + 13 * 4), ...u32(0)];

export function me1Save(f: SaveFixture): Uint8Array {
  const payload = Uint8Array.from([
    ...u32(50),
    ...str(f.careerId ?? "Brynja00"),
    ...zeros(16),
    ...plot(1, f.flags, f.ints),
    ...journal(1, f.quests),
    ...CODEX,
    ...date(f.date),
    ...u32(f.playtimeSec),
    ...gender(f),
    ...zeros(5),
    ...person(f),
    ...zeros(13),
    ...emptyStrings(1),
    ...u32(0), // no custom face
    ...emptyLists(2 + 4),
    ...zeros(16),
    ...emptyStrings(1),
    ...zeros(4 + 4 + 4 + 4 + 1 + 4 + 16 + 2 + 20 + 4 + 4),
    ...emptyLists(1),
    ...zeros(9),
    ...emptyStrings(1),
    ...f32(0),
    ...emptyLists(1),
    ...emptyStrings(2),
    ...str(f.map),
  ]);
  const blockSize = 100;
  const chunks = range(0, Math.ceil(payload.length / blockSize)).map((i) => {
    const chunk = payload.subarray(i * blockSize, (i + 1) * blockSize);
    return { size: chunk.length, data: [...deflateSync(chunk)] };
  });
  return Uint8Array.from([
    ...u32(0x9e2a83c1),
    ...u32(blockSize),
    ...u32(0),
    ...u32(payload.length),
    ...chunks.flatMap((c) => [...u32(c.data.length), ...u32(c.size)]),
    ...chunks.flatMap((c) => c.data),
  ]);
}

export function me2Save(f: SaveFixture): Uint8Array {
  return Uint8Array.from([
    ...header(2, f),
    ...gender(f),
    ...str("Soldier"),
    ...person(f),
    ...u32(0),
    ...emptyStrings(3),
    ...APPEARANCE,
    ...emptyLists(2),
    ...emptyStrings(6),
    ...emptyLists(1),
    ...zeros(32),
    ...str("face"),
    ...zeros(4 + 28),
    ...emptyLists(1),
    ...plot(2, f.flags, f.ints),
    ...journal(2, f.quests),
    ...CODEX,
    ...plot(2, f.importedFlags),
  ]);
}

export function me3Save(f: SaveFixture): Uint8Array {
  return Uint8Array.from([
    ...header(3, f),
    ...gender(f),
    ...str("Soldier"),
    ...zeros(12),
    ...person(f),
    ...u32(0),
    ...emptyStrings(3),
    ...APPEARANCE,
    ...u32(0),
    ...emptyLists(4),
    ...emptyStrings(8),
    ...emptyLists(2),
    ...zeros(40),
    ...str("face"),
    ...zeros(20),
    ...emptyLists(1),
    ...plot(3, f.flags, f.ints),
    ...journal(3, f.quests),
  ]);
}

// Texts: a Huffman tree that is a chain, each character one bit longer than the one before.

function chain(texts: string[]): { symbols: string[]; bits(s: string): number[] } {
  const symbols = [...new Set(["\0", ...texts.join("")])];
  const code = (char: string) => {
    const i = symbols.indexOf(char);
    const ones = new Array<number>(i).fill(1);
    return i === symbols.length - 1 ? ones : [...ones, 0];
  };
  return { symbols, bits: (s) => [...s, "\0"].flatMap(code) };
}

function packBits(bits: number[]): number[] {
  const bytes = zeros(Math.ceil(bits.length / 8));
  bits.forEach((bit, i) => (bytes[i >>> 3] |= bit << (i & 7)));
  return bytes;
}

/** A `.tlk` file; `female` holds the variants for a female Shepard. */
export function talkFile(texts: Record<number, string>, female: Record<number, string> = {}): Uint8Array {
  const { symbols, bits } = chain([...Object.values(texts), ...Object.values(female)]);
  const leaf = (char: string) => u32(~char.charCodeAt(0));
  const nodes = range(0, symbols.length - 1).map((i) => [
    ...leaf(symbols[i]),
    ...(i === symbols.length - 2 ? leaf(symbols[i + 1]) : u32(i + 1)),
  ]);
  const data: number[] = [];
  const refs = (entries: Record<number, string>) =>
    Object.entries(entries).flatMap(([id, value]) => {
      const at = data.length;
      data.push(...bits(value));
      return [...u32(Number(id)), ...u32(at)];
    });
  const maleRefs = refs(texts);
  const femaleRefs = refs(female);
  return Uint8Array.from([
    ...zeros(12),
    ...u32(maleRefs.length / 8),
    ...u32(femaleRefs.length / 8),
    ...u32(nodes.length),
    ...u32(0),
    ...maleRefs,
    ...femaleRefs,
    ...nodes.flat(),
    ...packBits(data),
  ]);
}

/** The binary part of a Mass Effect 1 talk object. */
export function talkObject(texts: Record<number, string>): number[] {
  const entries = Object.entries(texts);
  const { symbols, bits } = chain(Object.values(texts));
  // Branches first, then one leaf per character.
  const branches = symbols.length - 1;
  const nodes = [
    ...range(0, branches).map((i) => [0, ...u16(i === branches - 1 ? branches + i + 1 : i + 1), ...u16(branches + i)]),
    ...symbols.map((char) => [1, ...u16(char.charCodeAt(0))]),
  ];
  return [
    ...list(entries.map(([id], i) => [...u32(Number(id)), ...u32(1), ...u32(i)])),
    ...list(nodes),
    ...list(
      entries.map(([, value]) => {
        const data = packBits(bits(value));
        return [...u32(value.length), ...u32(data.length), ...data];
      }),
    ),
  ];
}

// Quests

export interface QuestFixture {
  isMission?: boolean;
  goals: [name: number, text: number, flag?: number][];
  tasks?: [name: number, text: number, isFinal?: boolean][];
}

export function questMap(quests: Record<number, QuestFixture>): number[] {
  return list(
    Object.entries(quests).map(([id, { isMission = true, goals, tasks = [] }]) => [
      ...u32(Number(id)),
      ...u32(0),
      ...u32(isMission ? 1 : 0),
      ...list(goals.map(([name, body, flag = -1]) => [...u32(0), ...u32(name), ...u32(body), ...u32(-1), ...u32(flag)])),
      ...list(
        tasks.map(([name, body, isFinal]) => [
          ...u32(0),
          ...u32(isFinal ? 1 : 0),
          ...u32(name),
          ...u32(body),
          ...emptyLists(1),
          ...zeros(8),
          ...str("A_WP"),
        ]),
      ),
      ...emptyLists(1),
    ]),
  );
}

// Packages

export interface ObjectFixture {
  className: string;
  name: string;
  binary: number[];
}

/** A package of chunks of Oodle blocks; the blocks are stored as they are (see `oodleIo`). */
export function packageFile(objects: ObjectFixture[]): Uint8Array {
  const classes = [...new Set(objects.map((o) => o.className))];
  const names = ["None", "IntProperty", "Version", ...classes, ...objects.map((o) => o.name)];
  const name = (n: string) => [...u32(names.indexOf(n)), ...u32(0)];
  const headerSize = 400;

  const nameTable = names.flatMap(str);
  const importTable = classes.flatMap((c) => [...zeros(20), ...name(c)]);
  const exportSize = 4 + 8 + 8 + 12 + 4 + 4 + 4 + 4 + 20;
  const importOffset = headerSize + nameTable.length;
  const exportOffset = importOffset + importTable.length;
  const dependsOffset = exportOffset + exportSize * objects.length;
  let at = dependsOffset;
  const bodies: number[] = [];
  const exportTable = objects.flatMap((o) => {
    const property = [...name("Version"), ...name("IntProperty"), ...u32(4), ...u32(0), ...u32(7)];
    const body = [...u32(0), ...property, ...name("None"), ...o.binary];
    const entry = [
      ...u32(-1 - classes.indexOf(o.className)),
      ...zeros(8),
      ...name(o.name),
      ...zeros(12),
      ...u32(body.length),
      ...u32(at),
      ...zeros(4 + 4 + 20),
    ];
    bodies.push(...body);
    at += body.length;
    return entry;
  });
  const content = [...nameTable, ...importTable, ...exportTable, ...bodies];

  // Two chunks, of blocks of 64 bytes.
  const blockSize = 64;
  const half = Math.ceil(content.length / 2);
  const chunks = [content.slice(0, half), content.slice(half)].map((data) => {
    const sizes = range(0, Math.ceil(data.length / blockSize)).map((i) => Math.min(blockSize, data.length - i * blockSize));
    return {
      size: data.length,
      stored: [
        ...u32(0x9e2a83c1),
        ...u32(blockSize),
        ...u32(data.length),
        ...u32(data.length),
        ...sizes.flatMap((size) => [...u32(size), ...u32(size)]),
        ...data,
      ],
    };
  });
  const chunkTable = chunks.map(({ size, stored }, i) => [
    ...u32(headerSize + (i === 0 ? 0 : half)),
    ...u32(size),
    ...u32(headerSize + (i === 0 ? 0 : chunks[0].stored.length)),
    ...u32(stored.length),
  ]);
  const head = [
    ...u32(0x9e2a83c1),
    ...zeros(8),
    ...str("None"),
    ...u32(0),
    ...u32(names.length),
    ...u32(headerSize),
    ...u32(objects.length),
    ...u32(exportOffset),
    ...u32(classes.length),
    ...u32(importOffset),
    ...u32(dependsOffset),
    ...zeros(32),
    ...u32(1),
    ...zeros(12),
    ...zeros(16),
    ...u32(0x400),
    ...list(chunkTable),
  ];
  return Uint8Array.from([...head, ...zeros(headerSize - head.length), ...chunks.flatMap((c) => c.stored)]);
}

/** Stands for the decompression of the blocks `packageFile` left as they are. */
export function oodleIo<T extends Io>(io: T): T {
  return {
    ...io,
    decompressOodle: async (blocks: { data: Uint8Array }[]) => Uint8Array.from(blocks.flatMap((b) => [...b.data])),
  };
}
