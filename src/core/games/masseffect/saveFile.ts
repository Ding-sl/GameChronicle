/**
 * Saves of the Mass Effect Legendary Edition: one reader per game, down to the same
 * reduced form. See docs/mass-effect.md.
 *
 * - Mass Effect 1: zlib chunks, payload version 50.
 * - Mass Effect 2 (version 30) and 3 (version 59): not compressed.
 *
 * Everything before the parts kept (plot table, journal, map) has to be walked through,
 * as the lists in between have no size of their own.
 */
import { inflate } from "../zlib";
import { Cursor } from "./cursor";

export type GameNumber = 1 | 2 | 3;

/** The story's variables: flags and counters, under the game's own numbers. */
export interface PlotState {
  /** Flags, 32 per word. */
  flags: Uint32Array;
  ints: ReadonlyMap<number, number>;
}

/** A journal entry: which of the quest's tasks were reached, in order. */
export interface QuestProgress {
  tasks: number[];
  /** Index of the goal under way (Mass Effect 3 only). */
  goal?: number;
}

export interface MassEffectSave {
  game: GameNumber;
  /** The save's own date and time, `YYYYMMDDhhmmss`. */
  stamp: string;
  realTimeMs: number;
  playtimeSec: number;
  level: number;
  firstName: string;
  isFemale: boolean;
  origin: number;
  notoriety: number;
  /** Name of the level package the player is in (`BioP_CitHub`). */
  map: string;
  plot: PlotState;
  quests: Map<number, QuestProgress>;
  /** Mass Effect 1: the career's id, the name of its folder. */
  careerId?: string;
  /** Mass Effect 2: the story of the Mass Effect 1 career it was started from. */
  importedPlot?: PlotState;
}

const PACKAGE_MAGIC = 0x9e2a83c1;
const ME1_VERSION = 50;
const ME2_VERSION = 30;
const ME3_VERSION = 59;

export function hasFlag(plot: PlotState, id: number): boolean {
  return ((plot.flags[id >>> 5] ?? 0) & (1 << (id & 31))) !== 0;
}

/** Seconds since midnight, day, month, year, in local time without a zone. */
function timestamp(c: Cursor): { stamp: string; realTimeMs: number } {
  const seconds = c.i32();
  const day = c.i32();
  const month = c.i32();
  const year = c.i32();
  if (month < 1 || month > 12 || day < 1 || day > 31 || seconds < 0 || seconds >= 86_400) {
    throw new Error("Mass Effect save: date expected");
  }
  const date = new Date(year, month - 1, day, 0, 0, seconds);
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  const time = `${pad(Math.floor(seconds / 3600))}${pad(Math.floor(seconds / 60) % 60)}${pad(seconds % 60)}`;
  return { stamp: `${pad(year, 4)}${pad(month)}${pad(day)}${time}`, realTimeMs: date.getTime() };
}

/** Mass Effect 1 and 2 store every counter in order, Mass Effect 3 only those it uses. */
function plotState(c: Cursor, game: GameNumber): PlotState {
  const flags = Uint32Array.from(c.list(() => c.u32()));
  if (game === 3) {
    const ints = new Map(c.list(() => [c.i32(), c.i32()] as const));
    c.skipList(() => c.skip(8)); // decimals
    return { flags, ints };
  }
  const ints = new Map(c.list(() => c.i32()).map((value, id) => [id, value] as const));
  c.skipList(() => c.skip(4)); // decimals
  return { flags, ints };
}

function journal(c: Cursor, game: GameNumber): Map<number, QuestProgress> {
  c.i32(); // counter
  const entries = c.list((): QuestProgress => {
    c.i32(); // counter
    c.bool(); // updated
    const goal = game === 3 ? { goal: c.i32() } : {};
    return { tasks: c.list(() => c.i32()), ...goal };
  });
  const ids = c.list(() => c.i32());
  if (ids.length !== entries.length) throw new Error("Mass Effect save: journal lists differ");
  return new Map(ids.map((id, i) => [id, entries[i]]));
}

function skipCodex(c: Cursor): void {
  c.skipList(() => c.skipList(() => c.skip(8)));
  c.skipList(() => c.skip(4));
}

/** A named value of `size` bytes. */
function skipNamed(c: Cursor, size: number): void {
  c.string();
  c.skip(size);
}

/** The custom face, when there is one. */
function skipHeadMorph(c: Cursor): void {
  if (!c.bool()) return;
  c.string();
  c.skipList(() => c.string());
  c.skipList(() => skipNamed(c, 4));
  c.skipList(() => skipNamed(c, 12));
  for (let i = 0; i < 4; i++) c.skipList(() => c.skip(12));
  c.skipList(() => skipNamed(c, 4));
  c.skipList(() => skipNamed(c, 16));
  c.skipList(() => c.strings(2));
}

/** Mass Effect 2 and 3: body, colours, then the face. */
function skipAppearance(c: Cursor): void {
  c.skip(1 + 13 * 4);
  skipHeadMorph(c);
}

/** What Mass Effect 2 and 3 saves start with. */
function header(c: Cursor, game: 2 | 3) {
  c.string(); // debug name
  const playtimeSec = Math.round(c.f32());
  c.i32(); // disc
  const map = c.string();
  if (game === 3) c.string(); // name shown for the map
  c.skip(1 + 4); // difficulty, end of game state
  const date = timestamp(c);
  c.skip(12 + 12 + 4); // position, rotation, loading tip
  c.skipList(() => skipNamed(c, 8)); // levels loaded
  c.skipList(() => skipNamed(c, 4)); // streaming
  c.skipList(() => c.skip(16 + 4)); // kismet flags
  for (let i = 0; i < game - 1; i++) c.skipList(() => c.skip(16 + 2)); // doors, then placeables
  c.skipList(() => c.skip(16)); // pawns
  return { playtimeSec, map, ...date };
}

function readMe2(c: Cursor): MassEffectSave {
  const head = header(c, 2);
  const isFemale = c.bool();
  c.string(); // class
  const level = c.i32();
  c.f32(); // experience
  const firstName = c.string();
  c.i32(); // last name
  const origin = c.u8();
  const notoriety = c.u8();
  c.i32(); // talent points
  c.strings(3); // mapped powers
  skipAppearance(c);
  const skipPower = () => {
    skipNamed(c, 4);
    skipNamed(c, 4);
  };
  c.skipList(skipPower);
  c.skipList(() => {
    skipNamed(c, 16); // weapon
    c.string(); // its ammo power
  });
  c.strings(6); // loadout
  c.skipList(() => skipNamed(c, 4)); // hot keys
  c.skip(7 * 4 + 4); // credits and resources
  c.string(); // face code
  c.skip(4); // class name
  c.skip(7 * 4); // Mass Effect 1 import bonus
  c.skipList(() => {
    c.string();
    c.skipList(skipPower);
    c.skip(8);
    c.strings(7);
  }); // squad
  const plot = plotState(c, 2);
  const quests = journal(c, 2);
  skipCodex(c);
  const importedPlot = plotState(c, 2);
  return { game: 2, ...head, level, firstName, isFemale, origin, notoriety, plot, quests, importedPlot };
}

function readMe3(c: Cursor): MassEffectSave {
  const head = header(c, 3);
  const isFemale = c.bool();
  c.string(); // class
  c.skip(3 * 4); // combat pawn, injured, casual
  const level = c.i32();
  c.f32(); // experience
  const firstName = c.string();
  c.i32(); // last name
  const origin = c.u8();
  const notoriety = c.u8();
  c.i32(); // talent points
  c.strings(3); // mapped powers
  skipAppearance(c);
  c.i32(); // emissive
  const skipPower = () => {
    skipNamed(c, 4 + 6 * 4);
    skipNamed(c, 4);
  };
  const skipWeapon = () => {
    skipNamed(c, 16);
    c.strings(2);
  };
  const skipWeaponMod = () => {
    c.string();
    c.skipList(() => c.string());
  };
  c.skipList(skipPower);
  c.skipList(() => c.skip(8)); // war assets
  c.skipList(skipWeapon);
  c.skipList(skipWeaponMod);
  c.strings(6 + 2); // loadout, primary and secondary weapons
  c.skipList(() => c.skip(4));
  c.skipList(() => c.strings(2)); // hot keys
  c.skip(4 + 7 * 4 + 8); // health, credits and resources, oxygen and fuel
  c.string(); // face code
  c.skip(4 + 16); // class name, character id
  c.skipList(() => {
    c.string();
    c.skipList(skipPower);
    c.skip(8);
    c.strings(7);
    c.skipList(skipWeaponMod);
    c.skip(4);
    c.skipList(skipWeapon);
  }); // squad
  const plot = plotState(c, 3);
  const quests = journal(c, 3);
  return { game: 3, ...head, level, firstName, isFemale, origin, notoriety, plot, quests };
}

/** The Mass Effect 1 container: zlib chunks after a table of their sizes. */
async function unpackMe1(bytes: Uint8Array): Promise<Uint8Array> {
  const c = new Cursor(bytes);
  c.u32(); // magic
  const blockSize = c.u32();
  c.u32(); // total compressed size
  const total = c.u32();
  if (blockSize === 0) throw new Error("Mass Effect 1 save: empty block size");
  const sizes = Array.from({ length: Math.ceil(total / blockSize) }, () => {
    const compressed = c.u32();
    c.u32(); // uncompressed size
    return compressed;
  });
  const out = new Uint8Array(total);
  let at = 0;
  for (const size of sizes) {
    const start = c.skip(size);
    const chunk = await inflate(bytes.subarray(start, start + size));
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

function skipMe1Talents(c: Cursor): void {
  c.skipList(() => c.skip(8)); // simple talents
  c.skipList(() => {
    c.skip(6 * 4);
    c.skipList(() => c.skip(4));
    c.skipList(() => c.skip(4));
  }); // complex talents
}

function skipMe1Item(c: Cursor): void {
  c.skip(4 + 1 + 4 + 4 + 4 + 4);
  c.skipList(() => c.skip(4 + 1 + 4 + 4)); // upgrades
}

function readMe1(c: Cursor): MassEffectSave {
  const version = c.i32();
  if (version !== ME1_VERSION) throw new Error(`Mass Effect 1 save version ${version} not read`);
  const careerId = c.string();
  c.skip(16); // date the career was created
  const plot = plotState(c, 1);
  const quests = journal(c, 1);
  skipCodex(c);
  const date = timestamp(c);
  const playtimeSec = c.i32();
  const isFemale = c.bool();
  c.skip(4 + 1); // class
  const level = c.i32();
  c.f32(); // experience
  const firstName = c.string();
  c.i32(); // last name
  const origin = c.u8();
  const notoriety = c.u8();
  c.skip(4 + 1 + 4 + 4); // specialization, Spectre rank, talent points
  c.string(); // mapped power
  skipHeadMorph(c);
  skipMe1Talents(c);
  for (let i = 0; i < 4; i++) c.skipList(() => skipMe1Item(c)); // equipment, weapons, inventory, buyback
  c.skip(4 * 4); // credits, grenades, medi-gel, omni-gel
  c.string(); // face code
  c.skip(4 + 4 + 4 + 4 + 1 + 4 + 4 * 4 + 2 + 5 * 4 + 4 + 4); // armour, weapons, health, shields
  c.skipList(() => c.skip(4)); // options
  c.skip(4 + 5);
  c.string();
  c.f32();
  c.skipList(() => c.skip(8));
  c.strings(2);
  const map = c.string();
  return {
    game: 1, ...date, playtimeSec, level, firstName, isFemale, origin, notoriety, map, plot, quests, careerId,
  };
}

export async function readSave(bytes: Uint8Array): Promise<MassEffectSave> {
  const c = new Cursor(bytes);
  const version = c.u32();
  if (version === PACKAGE_MAGIC) return readMe1(new Cursor(await unpackMe1(bytes)));
  if (version === ME2_VERSION) return readMe2(c);
  if (version === ME3_VERSION) return readMe3(c);
  throw new Error(`Mass Effect save version ${version} not read`);
}
