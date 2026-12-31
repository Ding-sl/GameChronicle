/** Getting at the values of an Unreal Engine save, once its properties are read (`gvas.ts`). */
import type { GvasProps, GvasValue } from "./gvas";

const TICKS_PER_MS = 10_000n;
/** 1 January 1970 in milliseconds since the year 1, where the engine's dates start. */
const UNIX_EPOCH_MS = 62_135_596_800_000n;

/** A date of the engine in milliseconds since 1970, in the time zone it was written in. */
export const ticksToMs = (ticks: bigint) => Number(ticks / TICKS_PER_MS - UNIX_EPOCH_MS);

export const isProps = (value: GvasValue): value is GvasProps =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Uint8Array);

/** A property games leave out when it has its default value; one that could not be read is an error. */
export function optional(props: GvasProps, name: string): GvasValue {
  if (name in props && props[name] === undefined) throw new Error(`GVAS property ${name} not read`);
  return props[name];
}

/** Absent, a number, a list or names; of another type, an error: it would count as nothing. */
export function numberOf(props: GvasProps, name: string): number | undefined {
  const value = optional(props, name);
  if (value !== undefined && typeof value !== "number") throw new Error(`GVAS property ${name} is not a number`);
  return value;
}

export function listOf(props: GvasProps, name: string): GvasValue[] {
  const value = optional(props, name);
  if (value !== undefined && !Array.isArray(value)) throw new Error(`GVAS property ${name} is not a list`);
  return value ?? [];
}

export function stringsOf(props: GvasProps, name: string): string[] {
  return listOf(props, name).map((item) => {
    if (typeof item !== "string") throw new Error(`GVAS property ${name} does not hold names`);
    return item;
  });
}

/** The value of a map at a key, for maps read as `[key, value]` pairs. */
export const entryOf = (map: GvasValue, key: GvasValue): GvasValue =>
  Array.isArray(map) ? map.find((e): e is GvasValue[] => Array.isArray(e) && e[0] === key)?.[1] : undefined;
