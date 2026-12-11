/**
 * Names of the world facts a save stores by key. The game ships no such table: each level
 * bundle holds, for every fact it uses, a record
 *   u32 length · path · u64 pathHash(path) · 14 bytes · u32 19 · "wf_<16 hex>"
 * and the save key of the fact is CityHash64 of that `wf_` name. The table is built once
 * from the installed archives and cached in the app data. See
 * docs/control-resonant.md#world-facts.
 */
import { joinPath, type Io } from "../../io";
import { Archive, type ArchiveFile } from "./archive";
import { factKey, pathHash } from "./hash";
import { warn } from "../../warnings";

/** Archives that hold the level bundles. */
export const BUNDLE_ARCHIVES = ["base-generic", "stream0-generic"];
const CACHE_VERSION = 1;
const CACHE_FILE = "control-resonant-facts.json";

const WF_LENGTH = 19; // "wf_" + 16 hex digits
const WF_PREFIX = [0x13, 0, 0, 0, 0x77, 0x66, 0x5f]; // u32 19, "wf_"
const RECORD_TAIL = WF_PREFIX.length - 3 + WF_LENGTH; // from the u32 to the end of the name
const GAP_AFTER_HASH = 14;
const MAX_PATH = 220;
/** Bytes kept from one piece of a bundle to the next, so records across them are found. */
const OVERLAP = MAX_PATH + 8 + GAP_AFTER_HASH + RECORD_TAIL + 8;
const HEX = /^[0-9a-f]{16}$/;

/** Fact path by save key (16 hex digits, as stored in the cache). */
export type FactNames = Map<string, string>;

export const keyHex = (key: bigint) => key.toString(16).padStart(16, "0");

interface FactCache {
  version: number;
  signature: string;
  facts: Record<string, string>;
}

function isWfPrefix(bytes: Uint8Array, at: number): boolean {
  for (let k = 0; k < WF_PREFIX.length; k++) if (bytes[at + k] !== WF_PREFIX[k]) return false;
  return true;
}

/** The fact path of the record whose `wf_` name starts at `at` (its u32 length), if any. */
function recordPath(bytes: Uint8Array, at: number): string | null {
  const hashAt = at - GAP_AFTER_HASH - 8;
  if (hashAt < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stored = view.getBigUint64(hashAt, true);
  for (let length = 3; length <= MAX_PATH && hashAt - length - 4 >= 0; length++) {
    if (view.getUint32(hashAt - length - 4, true) !== length) continue;
    const path = new TextDecoder().decode(bytes.subarray(hashAt - length, hashAt));
    if (pathHash(path) === stored) return path;
  }
  return null;
}

/** Adds the facts recorded in `bytes`, scanning `wf_` names that start at `from` or later. */
export function scanRecords(bytes: Uint8Array, from: number, names: FactNames): void {
  const last = bytes.length - (WF_PREFIX.length + WF_LENGTH - 3);
  for (let at = bytes.indexOf(0x13, from); at !== -1 && at <= last; at = bytes.indexOf(0x13, at + 1)) {
    if (!isWfPrefix(bytes, at)) continue;
    const wf = new TextDecoder().decode(bytes.subarray(at + 4, at + 4 + WF_LENGTH));
    if (!HEX.test(wf.slice(3))) continue;
    const key = keyHex(factKey(wf));
    if (names.has(key)) continue;
    const path = recordPath(bytes, at);
    if (path) names.set(key, path);
  }
}

async function scanBundle(archive: Archive, file: ArchiveFile, names: FactNames): Promise<void> {
  let carry = new Uint8Array(0);
  let from = 0;
  for await (const piece of archive.chunks(file)) {
    const bytes = new Uint8Array(carry.length + piece.length);
    bytes.set(carry);
    bytes.set(piece, carry.length);
    scanRecords(bytes, from, names);
    const keepFrom = Math.max(0, bytes.length - OVERLAP);
    carry = bytes.slice(keepFrom);
    // Names starting before the scan limit were already looked at.
    from = Math.max(0, bytes.length - (WF_PREFIX.length + WF_LENGTH - 3) + 1 - keepFrom);
  }
}

/** Identifies the installed archives: rebuilding is needed when the game is updated. */
async function signatureOf(io: Io, archiveDir: string): Promise<string> {
  const entries = await io.listDir(archiveDir);
  return BUNDLE_ARCHIVES.map((name) => {
    const toc = entries.find((e) => e.name === `${name}.rmdtoc`);
    if (!toc) throw new Error(`Missing archive ${name}.rmdtoc in ${archiveDir}`);
    return `${name}:${toc.size}:${Math.round(toc.mtimeMs)}`;
  }).join("|");
}

/** Reads every level bundle of the game: a minute or more. */
export async function buildFactNames(io: Io, archiveDir: string): Promise<FactNames> {
  const names: FactNames = new Map();
  for (const name of BUNDLE_ARCHIVES) {
    const archive = await Archive.open(io, archiveDir, name);
    for (const file of archive.files) {
      if (file.path.endsWith(".bundle")) await scanBundle(archive, file, names);
    }
  }
  return names;
}

/** The fact table, from the cache when the archives have not changed since it was built. */
export async function loadFactNames(io: Io, archiveDir: string): Promise<FactNames> {
  const cachePath = joinPath(io.dataDir, "cache", CACHE_FILE);
  const signature = await signatureOf(io, archiveDir);
  try {
    const stored = JSON.parse((await io.readText(cachePath)) ?? "null") as FactCache | null;
    if (stored?.version === CACHE_VERSION && stored.signature === signature) return new Map(Object.entries(stored.facts));
  } catch (error) {
    warn("cache", "Unreadable fact cache; it will be rebuilt", error);
  }
  const names = await buildFactNames(io, archiveDir);
  const cache: FactCache = { version: CACHE_VERSION, signature, facts: Object.fromEntries(names) };
  await io.writeText(cachePath, JSON.stringify(cache));
  return names;
}
