/**
 * What was read of the saves and of their copies, kept on disk: a file is 29 MB, and its checksums
 * take a tenth of a second. See docs/elden-ring.md#cache.
 */
import type { Io } from "../../io";
import { readCache, writeCache } from "../cacheFile";
import { md5 } from "./md5";
import { TOLD_FLAGS, type FileSlot, type KnownStates, type SaveFile, type SlotState } from "./saveFile";
import { ELDEN_RING_ID } from "./settings";

/** To raise when what `readSaveFile` gives changes. */
const FILE_VERSION = "1";
const CACHE_NAME = `${ELDEN_RING_ID}-saves`;
/** A state only has the flags of the tables: one read with other tables would lack some. */
const cacheVersion = () => `${FILE_VERSION}-${md5(new TextEncoder().encode(TOLD_FLAGS.join()))}`;

/** What a file held, and still does while its version is the same. */
export interface KeptFile {
  path: string;
  version: string;
  save: SaveFile;
}

interface StoredFiles {
  files: { path: string; version: string; account: number; listDigest: string; slots: Omit<FileSlot, "state" | "error">[] }[];
  /** By checksum: most characters of a file are as they were in the others. */
  states: Record<string, Omit<SlotState, "flags"> & { flags: number[] }>;
}

/** The states are added to `known`. */
export async function readKeptFiles(io: Io, known: KnownStates): Promise<KeptFile[]> {
  const decode = ({ files, states }: StoredFiles): KeptFile[] => {
    for (const [digest, state] of Object.entries(states)) {
      if (!known.has(digest)) known.set(digest, { ...state, flags: new Set(state.flags) });
    }
    return files.map(({ path, version, account, listDigest, slots }) => ({
      path,
      version,
      save: { account, listDigest, slots: slots.map((slot) => ({ ...slot, state: known.get(slot.digest) })) },
    }));
  };
  return (await readCache(io, CACHE_NAME, cacheVersion(), decode)) ?? [];
}

/** One with a character that is not understood is left out: the next version of the app may do better. */
export const isKeepable = ({ slots }: SaveFile) => slots.every((slot) => slot.state !== undefined);

export function writeKeptFiles(io: Io, kept: KeptFile[]): Promise<void> {
  const states: StoredFiles["states"] = {};
  const files = kept.map(({ path, version, save: { account, listDigest, slots } }) => {
    for (const { digest, state } of slots) if (state) states[digest] ??= { ...state, flags: [...state.flags] };
    return { path, version, account, listDigest, slots: slots.map(({ slot, digest, name, playtimeSec }) => ({ slot, digest, name, playtimeSec })) };
  });
  return writeCache<StoredFiles>(io, CACHE_NAME, cacheVersion(), { files, states });
}
