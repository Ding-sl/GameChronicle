/**
 * Reads Elden Ring's save, `ER0000.sl2`, and those of the mods that keep the same format under
 * another extension. Only the characters' slots and the list of them are read; the last part
 * of the file, which the game encrypts, is not. See docs/elden-ring.md#saves.
 */
import type { Io } from "../../io";
import { md5, toHex } from "./md5";
import { BOSSES } from "./tables/bosses";
import { FLAG_BLOCKS } from "./tables/flagBlocks";
import { GRACES } from "./tables/graces";

const ENTRY_COUNT = 12;
const ENTRIES_AT = 0x40;
const ENTRY_SIZE = 0x20;
const HEADER_SIZE = 0x300;
const MD5_SIZE = 16;

export const SLOT_COUNT = 10;
const SLOT_SIZE = 0x280000;
const LIST_SIZE = 0x60000;
const slotAt = (slot: number) => HEADER_SIZE + slot * (MD5_SIZE + SLOT_SIZE);
const LIST_AT = slotAt(SLOT_COUNT);
const ENCRYPTED_PART = SLOT_COUNT + 1;
const ENCRYPTED_AT = LIST_AT + MD5_SIZE + LIST_SIZE;

/** In the list of characters. */
const STEAM_ID_AT = 4;
const ACTIVE_AT = 0x1954;
const PROFILES_AT = ACTIVE_AT + SLOT_COUNT;
const PROFILE_SIZE = 0x24c;
const NAME_LENGTH = 16;

/** Highest save version with the shorter list of equipment. */
const OLD_EQUIPMENT_VERSION = 81;
const EVENT_FLAGS_SIZE = 0x1bf99f;
const FLAGS_PER_BLOCK = 1000;
const BLOCK_BYTES = 125;
/** One of these flags is set: the first in the first run, the next one in each New Game+. */
const FIRST_CYCLE_FLAG = 50;
const CYCLE_FLAG_COUNT = 9;
/** Told apart in every save known: a check that the flags are where they are looked for. */
const FLAG_NEVER_SET = 6000;
const FLAG_ALWAYS_SET = 6001;
/** Far above anything the game holds: past them, the read has lost its way. */
const MAX_REGIONS = 2000;
const MAX_LEVEL = 713;

/** An item's number, as in tables/items.ts, and its rank in the order they were obtained. */
export interface HeldItem {
  id: number;
  rank: number;
}

/** What a slot says of its character, whatever the file it is in. */
export interface SlotState {
  name: string;
  classId: number;
  level: number;
  /** `AA_BB_CC`: the map the character is on. */
  map: string;
  /** 0 in the first run, then the number of the New Game+. */
  cycle: number;
  /** Since the character was created. */
  deaths: number;
  /** Regions entered, in that order. */
  regions: readonly number[];
  /** Those of the boss and grace tables that are set. */
  flags: ReadonlySet<number>;
  /** Held or in the chest, oldest first. */
  items: readonly HeldItem[];
}

/** A character as found in one file. */
export interface FileSlot {
  slot: number;
  /** Checksum of the slot: the same everywhere the character is in the same state. */
  digest: string;
  name: string;
  playtimeSec: number;
  /** Missing when the slot is whole and yet not understood, `error` saying why. */
  state?: SlotState;
  error?: unknown;
}

export interface SaveFile {
  /** Number of the Steam account, as in the names of Steam's own files. */
  account: number;
  /** Checksum of the list of characters, which is after them in the file. */
  listDigest: string;
  slots: FileSlot[];
}

/** What the file holds is wrong, as opposed to a file that could not be opened. */
export class DamagedSaveError extends Error {}

function check(isTrue: boolean, message: string): asserts isTrue {
  if (!isTrue) throw new DamagedSaveError(`Elden Ring save: ${message}`);
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function readName(view: DataView, at: number): string {
  let name = "";
  for (let i = 0; i < NAME_LENGTH; i++) {
    const code = view.getUint16(at + i * 2, true);
    if (code === 0) break;
    name += String.fromCharCode(code);
  }
  return name;
}

/** Whether an event flag is set. */
function flagReader(events: Uint8Array): (flag: number) => boolean {
  return (flag) => {
    const block = FLAG_BLOCKS.get(Math.floor(flag / FLAGS_PER_BLOCK));
    if (block === undefined) throw new Error(`no place known for flag ${flag}`);
    const inBlock = flag % FLAGS_PER_BLOCK;
    return ((events[block * BLOCK_BYTES + (inBlock >> 3)] >> (7 - (inBlock & 7))) & 1) === 1;
  };
}

/** Those a state is asked for. */
export const TOLD_FLAGS = [...BOSSES, ...GRACES].map(([flag]) => flag);

/** Sizes of the lists of items: ordinary ones, then key items. */
const HELD = { ordinary: 0xa80, key: 0x180 };
const CHEST = { ordinary: 0x780, key: 0x80 };
const ITEM_SIZE = 12;

/** `bytes`: the slot after its checksum. */
export function readSlotState(bytes: Uint8Array): SlotState {
  const view = viewOf(bytes);
  const u32 = (at: number) => view.getUint32(at, true);
  const version = u32(0);
  check(version > 0, "empty slot");
  const map = [bytes[7], bytes[6], bytes[5]].map((n) => String(n).padStart(2, "0")).join("_");

  // Weapons and armour, each with a handle that the lists of items point to.
  const idOfHandle = new Map<number, number>();
  let at = 32;
  for (let left = version > OLD_EQUIPMENT_VERSION ? 0x1400 : 0x13fe; left > 0; left--) {
    const handle = u32(at);
    const type = handle >>> 28;
    if (handle !== 0) idOfHandle.set(handle, u32(at + 4));
    at += 8;
    if (handle !== 0 && type !== 0xc) at += type === 0x8 ? 13 : 8;
  }

  const player = at;
  const level = u32(player + 0x60);
  check(level > 0 && level <= MAX_LEVEL, "level out of range");
  const name = readName(view, player + 0x94);
  const classId = bytes[player + 0x94 + 35];
  at = player + 0x1b0 + 13 * 16 + 88 + 28 + 88 + 88;

  const items: HeldItem[] = [];
  const readItems = ({ ordinary, key }: typeof HELD) => {
    const readList = (start: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const handle = u32(start + i * ITEM_SIZE);
        if (handle === 0 || handle === 0xffffffff) continue;
        const id = itemId(handle, idOfHandle);
        if (id !== undefined) items.push({ id, rank: u32(start + i * ITEM_SIZE + 8) });
      }
    };
    readList(at + 4, ordinary);
    readList(at + 4 + ordinary * ITEM_SIZE + 4, key);
    at += 16 + (ordinary + key) * ITEM_SIZE;
  };
  readItems(HELD);
  at += 116 + 140 + 24;
  at += 4 + u32(at) * 8;
  at += 156 + 12 + 303;
  readItems(CHEST);
  at += 256;

  const regionCount = u32(at);
  check(regionCount <= MAX_REGIONS, "too many regions");
  const regions = Array.from({ length: regionCount }, (_, i) => u32(at + 4 + i * 4));
  at += 4 + regionCount * 4;
  at += 41 + 68 + 8;
  at += 8 + u32(at + 4);
  at += 52 + 0x1b588;
  at += 8 + u32(at + 4);
  at += 3;
  const deaths = u32(at);
  at += 26;

  check(at + EVENT_FLAGS_SIZE <= bytes.length, "slot shorter than expected");
  const isSet = flagReader(bytes.subarray(at, at + EVENT_FLAGS_SIZE));
  const cycles = Array.from({ length: CYCLE_FLAG_COUNT }, (_, i) => i).filter((i) => isSet(FIRST_CYCLE_FLAG + i));
  check(cycles.length === 1 && isSet(FLAG_ALWAYS_SET) && !isSet(FLAG_NEVER_SET), "event flags not where expected");
  return {
    name,
    classId,
    level,
    map,
    cycle: cycles[0],
    deaths,
    regions,
    flags: new Set(TOLD_FLAGS.filter(isSet)),
    items: items.sort((a, b) => a.rank - b.rank),
  };
}

/** The number of tables/items.ts, from the handle: weapons and armour have theirs in a list apart. */
function itemId(handle: number, idOfHandle: Map<number, number>): number | undefined {
  const type = handle >>> 28;
  const number = handle & 0x0fffffff;
  if (type === 0xb) return 0x40000000 + number;
  if (type === 0xa) return 0x20000000 + number;
  return idOfHandle.get(handle);
}

/**
 * The parts of the file are where every version of the game puts them, and `fileSize` holds them
 * all: the last one, which is not read, is part of a whole save.
 */
function checkHeader(header: Uint8Array, fileSize: number): void {
  check(header.length === HEADER_SIZE, "file too short");
  const view = viewOf(header);
  check(String.fromCharCode(...header.subarray(0, 4)) === "BND4", "not a save");
  check(view.getUint32(0x0c, true) === ENTRY_COUNT, "unexpected number of parts");
  const sizeOf = (part: number) => view.getUint32(ENTRIES_AT + part * ENTRY_SIZE + 8, true);
  const placeOf = (part: number) => view.getUint32(ENTRIES_AT + part * ENTRY_SIZE + 16, true);
  for (let i = 0; i <= SLOT_COUNT; i++) {
    const size = MD5_SIZE + (i < SLOT_COUNT ? SLOT_SIZE : LIST_SIZE);
    check(sizeOf(i) === size && placeOf(i) === slotAt(i), "unexpected layout");
  }
  check(placeOf(ENCRYPTED_PART) === ENCRYPTED_AT, "unexpected layout");
  check(fileSize >= ENCRYPTED_AT + sizeOf(ENCRYPTED_PART), "file too short");
}

/** A part of the file, whose checksum must be right. */
async function readPart(io: Io, path: string, at: number, size: number): Promise<{ digest: string; bytes: Uint8Array }> {
  const part = await io.readBytes(path, MD5_SIZE + size, at);
  check(part.length === MD5_SIZE + size, "file too short");
  const digest = toHex(part.subarray(0, MD5_SIZE));
  const bytes = part.subarray(MD5_SIZE);
  check(md5(bytes) === digest, "damaged, or changed while it was read");
  return { digest, bytes };
}

/** States already read, by checksum: most characters of a file are as they were in the others. */
export type KnownStates = Map<string, SlotState>;

async function readSlot(io: Io, path: string, slot: number, known: KnownStates): Promise<Pick<FileSlot, "digest" | "state" | "error">> {
  // Read even when its state is known: the checksum alone does not tell that this file still holds it.
  const { digest, bytes } = await readPart(io, path, slotAt(slot), SLOT_SIZE);
  try {
    const state = known.get(digest) ?? readSlotState(bytes);
    known.set(digest, state);
    return { digest, state };
  } catch (error) {
    return { digest, error };
  }
}

/** Enough to tell a file from another one, or from one that was never written down to its end. */
export const readListDigest = async (io: Io, path: string): Promise<string> => toHex(await io.readBytes(path, MD5_SIZE, LIST_AT));

/**
 * `fileSize` is the one its folder gives. Fails when the file is damaged, cut short, of another
 * kind, or replaced by the game meanwhile. A slot whose checksum is right and that is not understood
 * only leaves its own character out.
 */
export async function readSaveFile(io: Io, path: string, fileSize: number, known: KnownStates): Promise<SaveFile> {
  checkHeader(await io.readBytes(path, HEADER_SIZE), fileSize);
  const list = await readPart(io, path, LIST_AT, LIST_SIZE);
  const view = viewOf(list.bytes);
  const slots: FileSlot[] = [];
  for (let slot = 0; slot < SLOT_COUNT; slot++) {
    const active = list.bytes[ACTIVE_AT + slot];
    check(active <= 1, "unexpected list of characters");
    if (active === 0) continue;
    const profile = PROFILES_AT + slot * PROFILE_SIZE;
    const name = readName(view, profile);
    const found: FileSlot = {
      slot,
      name,
      playtimeSec: view.getUint32(profile + 38, true),
      ...(await readSlot(io, path, slot, known)),
    };
    const { state } = found;
    if (state && (state.name !== name || state.level !== view.getUint32(profile + 34, true))) {
      delete found.state;
      found.error = new Error("Elden Ring save: slot and list of characters disagree");
    }
    slots.push(found);
  }
  check((await readListDigest(io, path)) === list.digest, "changed while it was read");
  // The lower half of the 64-bit Steam id is the number of the account.
  return { account: view.getUint32(STEAM_ID_AT, true), listDigest: list.digest, slots };
}
