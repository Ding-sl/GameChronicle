/**
 * Crimson Desert save files (`save.save`, `lobby.save`): a 0x80-byte header, then a payload
 * encrypted with ChaCha20 and compressed as one raw LZ4 block, holding a PARC blob. See
 * docs/crimson-desert.md#saves.
 */
import { lz4Block } from "../lz4";
import { chacha20 } from "./crypto";
import { parseParc, readObjects, type ParcFile, type ParcObject } from "./parc";

const MAGIC = "SAVE";
const HEADER_SIZE = 0x80;
const NONCE_OFFSET = 0x1a;
const NONCE_SIZE = 16;
/** Payload sizes larger than this are not a save. */
const MAX_SIZE = 512 * 1024 * 1024;

/**
 * Save keys by container version. They are the same for every player and published by the
 * community's save editors.
 */
const SAVE_KEYS: Record<number, string> = {
  1: "9a4ae9117f9f7688148c6493c25dcb349a620ce35f0dda001dea43811d47aa00",
  2: "9a4beb127f9e748b148d6690c25cc9379a315bd56c28af6319fd559f1152ac00",
};

const hexBytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));

/** The decrypted and decompressed PARC blob of a save file. */
export function decryptSave(bytes: Uint8Array): Uint8Array {
  if (bytes.length < HEADER_SIZE || new TextDecoder().decode(bytes.subarray(0, 4)) !== MAGIC) {
    throw new Error("Not a Crimson Desert save file");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  const key = SAVE_KEYS[version];
  if (!key) throw new Error(`Unsupported Crimson Desert save version ${version}`);
  const size = view.getUint32(0x12, true);
  const payloadSize = view.getUint32(0x16, true);
  if (size > MAX_SIZE || HEADER_SIZE + payloadSize > bytes.length) throw new Error("Truncated Crimson Desert save");
  const nonce = bytes.slice(NONCE_OFFSET, NONCE_OFFSET + NONCE_SIZE);
  const compressed = chacha20(hexBytes(key), nonce, bytes.subarray(HEADER_SIZE, HEADER_SIZE + payloadSize));
  return lz4Block(compressed, size);
}

/** What the lobby file of a slot says about its save. */
export interface SlotInfo {
  /** Save time as the lobby records it: local wall-clock seconds. Stable: names the save. */
  localSeconds: number;
  /** Real time of the save, as Unix milliseconds. */
  realTimeMs: number;
}

/**
 * The lobby records the save time as local wall-clock seconds; the offset of the local time
 * zone at that moment turns it into real time.
 */
export function localSecondsToMs(localSeconds: number): number {
  const asUtc = localSeconds * 1000;
  return asUtc + new Date(asUtc).getTimezoneOffset() * 60_000;
}

export function readLobby(bytes: Uint8Array): SlotInfo {
  const lobby = readObjects(parseParc(decryptSave(bytes)), "LobbySaveData")[0];
  const slot = lobby?._slotSaveData as ParcObject | undefined;
  const generated = slot?._generatedTime;
  if (typeof generated !== "number") throw new Error("Crimson Desert lobby without a save time");
  return { localSeconds: generated, realTimeMs: localSecondsToMs(generated) };
}

/** Progress recorded in a save. Times are the game's own clocks: they only order events. */
export interface SaveProgress {
  quests: { key: number; state?: number; branchedTime?: number; completedTime?: number }[];
  missions: { key: number; state?: number; branchedTime?: number; completedTime?: number }[];
  knowledge: { key: number; learnedTime?: number }[];
  /** World time of the save (field time, milliseconds); only moves forward along a playthrough. */
  fieldTimeMs?: number;
}

const num = (v: unknown) => (typeof v === "number" ? v : undefined);
const list = (o: ParcObject | undefined, field: string) => (Array.isArray(o?.[field]) ? (o[field] as ParcObject[]) : []);

export function readSaveProgress(file: ParcFile): SaveProgress {
  const quest = readObjects(file, "QuestSaveData")[0];
  const knowledge = readObjects(file, "KnowledgeSaveData")[0];
  const transform = readObjects(file, "TransformSaveData")[0];
  const fieldKey = num(transform?._lastfieldInfoKey);
  const field = list(transform, "_fieldSaveDataList").find((f) => f._fieldInfoKey === fieldKey);
  return {
    quests: list(quest, "_questStateList").map((q) => ({
      key: num(q._questKey) ?? 0,
      state: num(q._state),
      branchedTime: num(q._branchedTime),
      completedTime: num(q._completedTime),
    })),
    missions: list(quest, "_missionStateList").map((m) => ({
      key: num(m._key) ?? 0,
      state: num(m._state),
      branchedTime: num(m._branchedTime),
      completedTime: num(m._completedTime),
    })),
    knowledge: list(knowledge, "_list").map((k) => ({ key: num(k._key) ?? 0, learnedTime: num(k._learnedFieldTime) })),
    fieldTimeMs: num(field?._fieldTimeRaw),
  };
}

export function readSave(bytes: Uint8Array): SaveProgress {
  return readSaveProgress(parseParc(decryptSave(bytes)));
}
