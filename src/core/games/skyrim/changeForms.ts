/**
 * Change forms of a save: what play changed in each form (quest, actor…) since the plugins.
 *
 * RefID (3 bytes, big-endian), u32 change flags, u8 type (low 6 bits; the top 2 give the
 * width of the two lengths: u8, u16 or u32), u8 version, length of the data, uncompressed
 * length (0 when the data is not zlib-compressed), data.
 */
import { inflate } from "../zlib";
import type { SaveBody } from "./saveFile";

export interface ChangeForm {
  /** 24-bit RefID. */
  refId: number;
  /** Which parts the data holds; their meaning depends on the type. */
  changeFlags: number;
  type: number;
  /** The data, decompressed on demand. */
  readData(): Promise<Uint8Array>;
}

/** Every change form of the save, in order. */
export function* changeForms({ body, changeFormsAt, changeFormCount }: SaveBody): Generator<ChangeForm> {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  let p = changeFormsAt;
  for (let i = 0; i < changeFormCount; i++) {
    const refId = (body[p] << 16) | (body[p + 1] << 8) | body[p + 2];
    const changeFlags = view.getUint32(p + 3, true);
    const type = body[p + 7] & 0x3f;
    const width = [1, 2, 4][body[p + 7] >> 6];
    p += 9;
    const readLength = () => {
      const value = width === 1 ? body[p] : width === 2 ? view.getUint16(p, true) : view.getUint32(p, true);
      p += width;
      return value;
    };
    const length = readLength();
    const uncompressed = readLength();
    const data = body.subarray(p, p + length);
    p += length;
    yield { refId, changeFlags, type, readData: async () => (uncompressed > 0 ? inflate(data) : data) };
  }
}

/** Variable-size integer: the low 2 bits give the width (1, 2 or 4 bytes). */
export function readVsval(view: DataView, at: number): [value: number, next: number] {
  const width = view.getUint8(at) & 3;
  if (width === 0) return [view.getUint8(at) >> 2, at + 1];
  if (width === 1) return [view.getUint16(at, true) >> 2, at + 2];
  return [view.getUint32(at, true) >>> 2, at + 4];
}
