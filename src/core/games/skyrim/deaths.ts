/**
 * Characters dead in a save, read from the change forms of actors (type 1).
 *
 * Actor data: the initial data, whose size depends on what changed; when physics moved the
 * actor (0x4), a vsval length and that many bytes; a u32; then a u32 of actor state, where
 * bit 23 alone among bits 22 to 25 means dead. The change flag for the life state (0x400) is
 * not enough: the player and actors never met may have it too.
 */
import type { Death } from "../../types";
import { formOfRefId, keyOf, readVsval, type FormKey } from "../bethesda/forms";
import { changeForms } from "./changeForms";
import type { GameNames } from "./names";
import { parseSaveTables } from "./saveFile";

const CHANGE_FORM_ACTOR = 1;
const CHANGE_MOVED = 0x2;
const CHANGE_HAVOK = 0x4;
const CHANGE_LIFE_STATE = 0x400;
/** The actor left its cell, or became a persistent reference. */
const CHANGE_CELL = 0x8 | 0x2000000 | 0x4000000;
/** Initial data: cell and position, plus the new cell, or plus flags and the base of a created actor. */
const MOVED_SIZE = 27;
const CELL_CHANGED_SIZE = 34;
const CREATED_SIZE = 31;
/** Where the RefID of its base sits in the initial data of an actor created during play. */
const CREATED_BASE_AT = 28;
/** With another of these bits, the actor may be in another state (unconscious, restrained…). */
const STATE_MASK = 0x3c00000;
const STATE_DEAD = 0x800000;
const REF_CREATED = 2;
const PLAYER_REF = 0x400014;
/**
 * What follows the killer's RefID and one byte of flags. The parts before it vary in size,
 * so the killer is found by this constant run of bytes.
 */
const AFTER_KILLER = [0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0];
const KILLER_SIZE = 4;

/** A dead actor as the save records it, before any name is looked up. */
export interface RawDeath {
  /** RefID as Dialogue History writes it ("42BF9E"). */
  refId: string;
  /** Its placed reference, or its base when it was created during play; null when unknown. */
  form: FormKey | null;
  isCreated: boolean;
  isByPlayer: boolean;
}

const readRefId = (data: Uint8Array, at: number) => (data[at] << 16) | (data[at + 1] << 8) | data[at + 2];

/** Offset of the actor state in the data of an actor's change form. */
function stateOffset(view: DataView, changeFlags: number, isCreated: boolean): number {
  let at = 0;
  if (isCreated) at = CREATED_SIZE;
  else if (changeFlags & CHANGE_CELL) at = CELL_CHANGED_SIZE;
  else if (changeFlags & (CHANGE_MOVED | CHANGE_HAVOK)) at = MOVED_SIZE;
  if (changeFlags & CHANGE_HAVOK) {
    const [length, next] = readVsval(view, at);
    at = next + length;
  }
  return at + 4;
}

/** RefID of the killer (0 when the game knows none); null when it cannot be told for sure. */
function killerOf(data: Uint8Array, from: number): number | null {
  let killer: number | null = null;
  for (let at = from; at + KILLER_SIZE + AFTER_KILLER.length <= data.length; at++) {
    if (!AFTER_KILLER.every((byte, i) => data[at + KILLER_SIZE + i] === byte)) continue;
    if (killer !== null) return null;
    killer = readRefId(data, at);
  }
  return killer;
}

/** Every dead actor of a save, named or not. */
export async function readDeadActors(bytes: Uint8Array): Promise<RawDeath[]> {
  const save = parseSaveTables(bytes);
  const dead: RawDeath[] = [];
  for (const { type, changeFlags, refId, readData } of changeForms(save)) {
    if (type !== CHANGE_FORM_ACTOR || !(changeFlags & CHANGE_LIFE_STATE) || refId === PLAYER_REF) continue;
    const isCreated = refId >>> 22 === REF_CREATED;
    const data = await readData();
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const stateAt = stateOffset(view, changeFlags, isCreated);
    if ((view.getUint32(stateAt, true) & STATE_MASK) !== STATE_DEAD) continue;
    dead.push({
      refId: refId.toString(16).toUpperCase().padStart(6, "0"),
      form: formOfRefId(isCreated ? readRefId(data, CREATED_BASE_AT) : refId, save),
      isCreated,
      isByPlayer: killerOf(data, stateAt) === PLAYER_REF,
    });
  }
  return dead;
}

/**
 * The deaths worth telling: those of characters met in dialogue, and the player's victims
 * with a name of their own (the boss of a dungeon). Animals and ordinary enemies share
 * theirs; the death of a stranger by another hand is not the player's to know.
 * `speakers`: RefID -> name recorded by Dialogue History, in the same save.
 */
export async function nameDeaths(
  raw: RawDeath[],
  names: GameNames,
  speakers: Map<string, string | undefined>,
): Promise<Death[]> {
  const deaths: Death[] = [];
  for (const { refId, form, isCreated, isByPlayer } of raw) {
    if (!form) continue;
    if (speakers.has(refId)) {
      const spokenName = speakers.get(refId);
      const recordName = await names.name(form);
      // The game gives the RefID of a removed actor to another: only a matching name tells.
      if (isCreated && spokenName !== recordName) continue;
      // Mods may rename NPCs during play: the recorded name is the one the player saw.
      const name = spokenName ?? recordName;
      if (!name) continue;
      deaths.push({ id: isCreated ? `created|${refId}|${name}` : keyOf(form), name, isByPlayer, hasSpoken: true });
    } else if (isByPlayer && !isCreated) {
      const name = await names.properName(form);
      if (name) deaths.push({ id: keyOf(form), name, isByPlayer, hasSpoken: false });
    }
  }
  return deaths;
}

/**
 * The deaths of each save without the strangers who share a name with another victim: one
 * record placed several times is a kind of enemy, not somebody. Judged over every save at
 * once, since an enemy that comes back to life would leave another one alone under that name.
 */
export function withoutKinds(deaths: Map<string, Death[]>): Map<string, Death[]> {
  const idsOfName = new Map<string, Set<string>>();
  for (const { id, name } of [...deaths.values()].flat()) {
    idsOfName.set(name, (idsOfName.get(name) ?? new Set()).add(id));
  }
  const isSomebody = ({ name, hasSpoken }: Death) => hasSpoken || idsOfName.get(name)!.size === 1;
  return new Map([...deaths].map(([file, dead]) => [file, dead.filter(isSomebody)]));
}
