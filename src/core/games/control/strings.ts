/** The game's localized string table: `string_table.bin` (count, then UTF-8 key + UTF-16 text). */
export function parseStringTable(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const utf8 = new TextDecoder();
  const utf16 = new TextDecoder("utf-16le");
  const table = new Map<string, string>();
  const count = view.getInt32(0, true);
  let at = 4;
  for (let i = 0; i < count; i++) {
    const keyLength = view.getInt32(at, true);
    const key = utf8.decode(bytes.subarray(at + 4, at + 4 + keyLength));
    at += 4 + keyLength;
    const textLength = view.getInt32(at, true) * 2;
    table.set(key, utf16.decode(bytes.subarray(at + 4, at + 4 + textLength)));
    at += 4 + textLength;
  }
  return table;
}
