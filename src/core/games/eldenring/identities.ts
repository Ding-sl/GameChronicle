/**
 * Which id was given to which character, kept from one reading to the next. The chronicle, notes
 * and tasks of a character are found by its id, and no number of the save tells two characters of the
 * same name and class apart: without a record, a file found later would give one the id of the other.
 * See docs/elden-ring.md#ids.
 */
import type { Io } from "../../io";
import { isShared, lastOf, restoredState, SAME_JOURNEY_REGIONS, stateKeys, type Characters, type SaveKind, type Trace } from "./parties";

export interface KnownCharacter {
  /** Its states, by key: they are its own for good. */
  states: ReadonlySet<string>;
  /** Its last state, to recognize it when no file holds any of these. */
  last: Trace;
  /** The earlier state the player brought back since, as long as nothing was played from it. */
  restored?: Trace;
}

export interface Identities {
  /** By id, New Game+ left out. */
  characters: ReadonlyMap<string, KnownCharacter>;
  /** States of the mods' saves that are the game's own, not played there: by kind, then by key. */
  imported: ReadonlyMap<SaveKind, ReadonlySet<string>>;
}

export const NOTHING_KNOWN: Identities = { characters: new Map(), imported: new Map() };

const ID = /^(sl2|co2|err)-[0-9a-f]{8}(?:-\d+)?$/;

/**
 * `known` with what was found since; null when there is nothing new. What is already there stays,
 * the places a character was found in too:
 * a state never changes character. `isSure`: false for a character that may be told otherwise once
 * a file is read.
 */
export function withFound(known: Identities, found: Characters, isSure: (kind: SaveKind, name: string) => boolean): Identities | null {
  const characters = new Map(known.characters);
  const imported = new Map(known.imported);
  let isNew = false;
  for (const { id, kind, states } of found.lineages) {
    const before = characters.get(id);
    const added = states.flatMap(stateKeys).filter((key) => !before?.states.has(key));
    const latest = lastOf(states);
    const isLater = !before || latest.savedAtSec >= before.last.savedAtSec;
    // Moved to another slot or account without being played, it is only recognized there later on.
    const isMoved = before !== undefined && isLater && latest.places.some((place) => !isShared([place], before.last.places));
    // Kept until the character is found further, or as it was: its files may be out of reach meanwhile.
    const isPlayed = isLater && latest.playtimeSec !== before?.last.playtimeSec;
    const isOver = isPlayed || latest.currentPlaces.length > 0;
    const restored = restoredState(states) ?? (isOver ? undefined : before?.restored);
    const isRestoredNew = restored?.playtimeSec !== before?.restored?.playtimeSec;
    if ((added.length === 0 && !isMoved && !isRestoredNew) || !isSure(kind, states[0].state.name)) continue;
    const last = isLater ? latest : before.last;
    const isSameState = before !== undefined && last.playtimeSec === before.last.playtimeSec;
    const places = isSameState ? [...before.last.places, ...last.places.filter((place) => !isShared([place], before.last.places))] : last.places;
    characters.set(id, { states: new Set([...(before?.states ?? []), ...added]), last: { ...last, places }, restored });
    isNew = true;
  }
  for (const { kind, state } of found.imported) {
    const before = imported.get(kind);
    const added = stateKeys(state).filter((key) => !before?.has(key));
    if (added.length === 0 || !isSure(kind, state.state.name)) continue;
    imported.set(kind, new Set([...(before ?? []), ...added]));
    isNew = true;
  }
  return isNew ? { characters, imported } : null;
}

type Json = Record<string, unknown>;

function check(isTrue: boolean): asserts isTrue {
  if (!isTrue) throw new Error("ids of the characters: not understood");
}
function asRecord(value: unknown): Json {
  check(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Json;
}
function listOf<T>(value: unknown, isItem: (item: unknown) => item is T): T[] {
  check(Array.isArray(value) && value.every(isItem));
  return value as T[];
}
const isNumber = (value: unknown): value is number => typeof value === "number";
const isText = (value: unknown): value is string => typeof value === "string";
function asNumber(value: unknown): number {
  check(isNumber(value));
  return value;
}

function asTrace(value: unknown): Trace {
  const { places, playtimeSec, savedAtSec, cycle, regions } = asRecord(value);
  return {
    places: listOf(places, (p): p is Json => typeof p === "object" && p !== null).map(({ account, slot }) => ({ account: asNumber(account), slot: asNumber(slot) })),
    playtimeSec: asNumber(playtimeSec),
    savedAtSec: asNumber(savedAtSec),
    state: { cycle: asNumber(cycle), regions: listOf(regions, isNumber) },
  };
}

/** Fails when the file is there and not understood: other ids would open other characters' notes. */
export async function readIdentities(io: Io, path: string): Promise<Identities> {
  const text = await io.readText(path);
  if (text === null) return NOTHING_KNOWN;
  const json = asRecord(JSON.parse(text));
  return {
    characters: new Map(
      Object.entries(asRecord(json.characters)).map(([id, value]) => {
        check(ID.test(id));
        const { states, last, restored } = asRecord(value);
        return [
          id,
          {
            states: new Set(listOf(states, isText)),
            last: asTrace(last),
            restored: restored === undefined ? undefined : asTrace(restored),
          },
        ];
      }),
    ),
    imported: new Map(
      Object.entries(asRecord(json.imported)).map(([kind, keys]) => {
        check(ID.test(`${kind}-00000000`));
        return [kind as SaveKind, new Set(listOf(keys, isText))];
      }),
    ),
  };
}

export function formatIdentities({ characters, imported }: Identities): string {
  const formatTrace = ({ places, playtimeSec, savedAtSec, state: { cycle, regions } }: Trace) => ({
    places,
    playtimeSec,
    savedAtSec,
    cycle,
    regions: regions.slice(0, SAME_JOURNEY_REGIONS),
  });
  return JSON.stringify({
    characters: Object.fromEntries(
      [...characters].map(([id, { states, last, restored }]) => [
        id,
        { states: [...states], last: formatTrace(last), restored: restored && formatTrace(restored) },
      ]),
    ),
    imported: Object.fromEntries([...imported].map(([kind, keys]) => [kind, [...keys]])),
  });
}
