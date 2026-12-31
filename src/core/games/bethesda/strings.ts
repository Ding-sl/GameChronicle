/**
 * Localized texts: the tables a plugin's text fields point into.
 *
 * .strings: u32 count, u32 data size, count x (u32 id, u32 offset into data), then the
 * data, null-terminated strings. The .dlstrings and .ilstrings variants (journal entries,
 * dialogue) prefix each with a u32 length, its null included.
 */

/** UTF-8 when valid, Windows-1252 otherwise (Skyrim writes either depending on the mod). */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function parseStrings(bytes: Uint8Array, isLengthPrefixed = false): Map<number, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(0, true);
  const dataStart = 8 + count * 8;
  const out = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const id = view.getUint32(8 + i * 8, true);
    const start = dataStart + view.getUint32(12 + i * 8, true) + (isLengthPrefixed ? 4 : 0);
    const end = bytes.indexOf(0, start);
    if (end < 0) throw new Error("Table of texts cut short");
    out.set(id, decodeText(bytes.subarray(start, end)));
  }
  return out;
}
