/** Small made-up Elden Ring saves and Steam statistics. */
import { createHash } from "node:crypto";
import { FLAG_BLOCKS } from "../src/core/games/eldenring/tables/flagBlocks";

const SLOT_SIZE = 0x280000;
const PART_SIZE = 0x10 + SLOT_SIZE;
const LIST_SIZE = 0x60000;
const LIST_AT = 0x300 + 10 * PART_SIZE;
/** Where the slot of the first character begins, checksum included. */
export const FIRST_SLOT_AT = 0x300;
export const LIST_CHECKSUM_AT = LIST_AT;
/** The part the game encrypts, never read: only its place and its size matter. */
const ENCRYPTED_AT = LIST_AT + 0x10 + LIST_SIZE;
const ENCRYPTED_SIZE = 0x40;

export interface SlotFixture {
  name?: string;
  classId?: number;
  level?: number;
  playtimeSec: number;
  /** AA, BB, CC. */
  map?: [number, number, number];
  cycle?: number;
  deaths?: number;
  regions?: number[];
  flags?: number[];
  /** Weapon numbers, held. */
  weapons?: number[];
  /** Numbers of tables/items.ts for the rest: talismans, then goods. */
  held?: number[];
  chest?: number[];
  version?: number;
  /** Anything that changes the slot and tells nothing. */
  noise?: number;
}

const md5 = (data: Uint8Array) => createHash("md5").update(data).digest();

const writeName = (view: DataView, at: number, name: string) => [...name].forEach((c, i) => view.setUint16(at + i * 2, c.charCodeAt(0), true));

export function slotBytes(fixture: SlotFixture): Uint8Array {
  const { name = "Brynja", classId = 3, level = 10, map = [60, 42, 36], cycle = 0, deaths = 0, regions = [], flags = [], weapons = [], held = [], chest = [], version = 200 } = fixture;
  const bytes = new Uint8Array(SLOT_SIZE);
  const view = new DataView(bytes.buffer);
  const u32 = (at: number, value: number) => view.setUint32(at, value, true);
  u32(0, version);
  bytes.set([0, map[2], map[1], map[0]], 4);
  u32(8, fixture.noise ?? 0);

  let at = 32;
  const count = version > 81 ? 0x1400 : 0x13fe;
  // One of each kind of equipment has its own size here: weapon, armour, ash of war.
  const equipment = [...weapons.map((id, i) => [0x80800000 + i, id, 21]), [0x90800000, 0x10009c40, 16], [0xc0800000, 0x80002710, 8]];
  for (let i = 0; i < count; i++) {
    const [handle, id, size] = equipment[i] ?? [0, 0, 8];
    u32(at, handle);
    u32(at + 4, id);
    at += size;
  }

  u32(at + 0x60, level);
  writeName(view, at + 0x94, name);
  bytes[at + 0x94 + 35] = classId;
  at += 0x1b0 + 500;

  let rank = 100;
  const list = (handles: number[], ordinary: number, key: number) => {
    // The last one goes with the key items.
    const last = handles.slice(-1);
    handles.slice(0, -1).forEach((handle, i) => [handle, 1, rank++].forEach((v, j) => u32(at + 4 + i * 12 + j * 4, v)));
    last.forEach((handle, i) => [handle, 1, rank++].forEach((v, j) => u32(at + 8 + ordinary * 12 + i * 12 + j * 4, v)));
    at += 16 + (ordinary + key) * 12;
  };
  const handleOf = (id: number) => (id >= 0x40000000 ? 0xb0000000 + (id - 0x40000000) : 0xa0000000 + (id - 0x20000000));
  list([...weapons.map((_, i) => 0x80800000 + i), 0x90800000, ...held.map(handleOf)], 2688, 384);
  at += 280;
  u32(at, 2);
  at += 4 + 2 * 8 + 471;
  list(chest.map(handleOf), 0x780, 0x80);
  at += 256;
  u32(at, regions.length);
  regions.forEach((region, i) => u32(at + 4 + i * 4, region));
  at += 4 + regions.length * 4 + 117;
  u32(at + 4, 0x100);
  at += 8 + 0x100 + 52 + 0x1b588;
  u32(at + 4, 0x40);
  at += 8 + 0x40 + 3;
  u32(at, deaths);
  at += 26;
  for (const flag of [...flags, 50 + cycle, 6001]) {
    const block = FLAG_BLOCKS.get(Math.floor(flag / 1000))!;
    bytes[at + block * 125 + ((flag % 1000) >> 3)] |= 1 << (7 - ((flag % 1000) & 7));
  }
  return bytes;
}

/** The save of an account; `slots` by number. */
export function saveFile(slots: Record<number, SlotFixture>, account = 4242): Uint8Array {
  const file = new Uint8Array(ENCRYPTED_AT + ENCRYPTED_SIZE);
  const view = new DataView(file.buffer);
  file.set([0x42, 0x4e, 0x44, 0x34]);
  view.setUint32(0x0c, 12, true);
  for (let i = 0; i <= 10; i++) {
    const entry = 0x40 + i * 0x20;
    view.setUint32(entry, 0x50, true);
    view.setUint32(entry + 4, 0xffffffff, true);
    view.setUint32(entry + 8, i < 10 ? PART_SIZE : 0x10 + LIST_SIZE, true);
    view.setUint32(entry + 16, FIRST_SLOT_AT + i * PART_SIZE, true);
  }
  view.setUint32(0x40 + 11 * 0x20 + 8, ENCRYPTED_SIZE, true);
  view.setUint32(0x40 + 11 * 0x20 + 16, ENCRYPTED_AT, true);
  const list = file.subarray(LIST_AT + 0x10, ENCRYPTED_AT);
  const listView = new DataView(file.buffer, LIST_AT + 0x10);
  listView.setUint32(4, account, true);
  listView.setUint32(8, 0x01100001, true);
  for (const [number, fixture] of Object.entries(slots)) {
    const slot = Number(number);
    const bytes = slotBytes(fixture);
    file.set(md5(bytes), FIRST_SLOT_AT + slot * PART_SIZE);
    file.set(bytes, FIRST_SLOT_AT + slot * PART_SIZE + 0x10);
    list[0x1954 + slot] = 1;
    const profile = 0x195e + slot * 0x24c;
    writeName(listView, profile, fixture.name ?? "Brynja");
    listView.setUint32(profile + 34, fixture.level ?? 10, true);
    listView.setUint32(profile + 38, fixture.playtimeSec, true);
  }
  file.set(md5(list), LIST_AT);
  return file;
}

type Values = { [name: string]: Values | number | string };

/** Steam's binary KeyValues. */
function keyValues(values: Values): number[] {
  const text = (value: string) => [...new TextEncoder().encode(value), 0];
  const int = (value: number) => [...new Uint8Array(new Int32Array([value]).buffer)];
  const entries = Object.entries(values).flatMap(([name, value]) => {
    if (typeof value === "number") return [2, ...text(name), ...int(value)];
    if (typeof value === "string") return [1, ...text(name), ...text(value)];
    return [0, ...text(name), ...keyValues(value)];
  });
  return [...entries, 8];
}

/** When the achievements were unlocked, by group then by number in the group. */
export function steamStats(times: Record<number, Record<number, number>>): Uint8Array {
  const stats = Object.entries(times).map(([stat, bits]) => [stat, { data: 1, AchievementTimes: bits as Values }]);
  return Uint8Array.from(keyValues({ cache: { crc: 7, PendingChanges: 0, note: "made up", ...Object.fromEntries(stats) } }));
}
