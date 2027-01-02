/**
 * The game's JSON: it may hold `NaN`, `Infinity` and unquoted number keys, which `JSON.parse`
 * refuses, and most of its sections are texts that hold JSON in turn. Recent versions leave out
 * the values equal to their default (0, false, an empty text or list); older ones write them,
 * with null for an empty text or list. Anything else than the expected type is an error: a value
 * read as missing would be told as something that did not happen.
 */

export type JsonObject = Record<string, unknown>;

/** End of the quoted text that starts at `start`. */
function endOfText(json: string, start: number): number {
  let end = start;
  for (;;) {
    end = json.indexOf('"', end + 1);
    if (end < 0) return json.length;
    let slashes = 0;
    while (json[end - 1 - slashes] === "\\") slashes++;
    if (slashes % 2 === 0) return end + 1;
  }
}

/** The same JSON as `JSON.parse` accepts it: what is not a number becomes null. */
function standardJson(json: string): string {
  const parts: string[] = [];
  let at = 0;
  while (at < json.length) {
    const quote = json.indexOf('"', at);
    const end = quote < 0 ? json.length : quote;
    parts.push(
      json
        .slice(at, end)
        .replace(/-?\bInfinity\b|\bNaN\b/g, "null")
        .replace(/([{,]\s*)(-?\d+)(?=\s*:)/g, '$1"$2"'),
    );
    if (quote < 0) break;
    at = endOfText(json, quote);
    parts.push(json.slice(quote, at));
  }
  return parts.join("");
}

function wrongType(what: string): Error {
  return new Error(`The Long Dark data: unexpected type for ${what}`);
}

export function asObject(value: unknown, what: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw wrongType(what);
  return value as JsonObject;
}

export function parseObject(json: string, what: string): JsonObject {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    value = JSON.parse(standardJson(json));
  }
  return asObject(value, what);
}

/** A section kept as a text that holds JSON; it is always there. */
export function readSection(from: JsonObject, key: string): JsonObject {
  const value = from[key];
  if (typeof value !== "string") throw wrongType(key);
  return parseObject(value, key);
}

export function readText(from: JsonObject, key: string): string {
  const value = from[key] ?? "";
  if (typeof value !== "string") throw wrongType(key);
  return value;
}

export function readNumber(from: JsonObject, key: string): number {
  const value = from[key] === undefined ? 0 : from[key];
  if (typeof value !== "number") throw wrongType(key);
  return value;
}

export function readFlag(from: JsonObject, key: string): boolean {
  const value = from[key] === undefined ? false : from[key];
  if (typeof value !== "boolean") throw wrongType(key);
  return value;
}

export function readList(from: JsonObject, key: string): unknown[] {
  const value = from[key] ?? [];
  if (!Array.isArray(value)) throw wrongType(key);
  return value;
}

export const readObjects = (from: JsonObject, key: string): JsonObject[] =>
  readList(from, key).map((item) => asObject(item, key));

export function readTexts(from: JsonObject, key: string): string[] {
  return readList(from, key).map((item) => {
    if (item !== null && typeof item !== "string") throw wrongType(key);
    return item ?? "";
  });
}
