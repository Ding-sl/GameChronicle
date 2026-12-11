/**
 * CONTROL Resonant save files. A save is four files named `slot-<n>_<save>-<part>`, where
 * `<save>` is `auto-<0..9>` (rotating autosaves), `key-<id>` (story key moments) or
 * `return`. See docs/control-resonant.md#saves.
 */

export const SAVE_PARTS = ["header", "persi-global", "bundle-container", "player"] as const;

const SAVE_NAME = /^slot-(\d+)_((?:auto-\d+)|(?:key-\d+)|return)-(header|persi-global|bundle-container|player)$/;

export interface SaveFileName {
  slot: number;
  /** `auto-3`, `key-418564236`, `return`. */
  save: string;
  part: (typeof SAVE_PARTS)[number];
}

export function parseSaveFileName(name: string): SaveFileName | null {
  const m = SAVE_NAME.exec(name);
  return m ? { slot: Number(m[1]), save: m[2], part: m[3] as SaveFileName["part"] } : null;
}

export const saveFilePrefix = (slot: number, save: string) => `slot-${slot}_${save}`;

const MAGIC = "RMDB";
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function checkMagic(bytes: Uint8Array): void {
  if (bytes.length < 16 || new TextDecoder().decode(bytes.subarray(0, 4)) !== MAGIC) {
    throw new Error("Not a CONTROL Resonant save file");
  }
}

export interface SaveHeader {
  realTimeMs: number;
  playtimeSec: number;
  /** Internal path of the save point, e.g. `/zone_frontline/areas/area_central_frontline/…`. */
  savePoint: string;
}

export function parseSaveHeader(bytes: Uint8Array): SaveHeader {
  checkMagic(bytes);
  const view = viewOf(bytes);
  const length = view.getUint32(0x2d, true);
  return {
    realTimeMs: view.getUint32(0x14, true) * 1000,
    playtimeSec: view.getUint32(0x29, true),
    savePoint: new TextDecoder().decode(bytes.subarray(0x31, 0x31 + length)),
  };
}

/** World facts of a save: numeric values and booleans, keyed by fact key. */
export interface WorldFacts {
  numbers: Map<bigint, number>;
  flags: Map<bigint, boolean>;
}

export function parseWorldFacts(bytes: Uint8Array): WorldFacts {
  checkMagic(bytes);
  const view = viewOf(bytes);
  let at = 16 + 8; // header, then two u32 of unknown use
  const numbers = new Map<bigint, number>();
  const numberCount = view.getUint32(at, true);
  at += 4;
  for (let i = 0; i < numberCount; i++, at += 16) {
    numbers.set(view.getBigUint64(at, true), view.getFloat64(at + 8, true));
  }
  const flags = new Map<bigint, boolean>();
  const flagCount = view.getUint32(at, true);
  at += 4;
  for (let i = 0; i < flagCount; i++, at += 9) {
    flags.set(view.getBigUint64(at, true), view.getUint8(at + 8) !== 0);
  }
  return { numbers, flags };
}
