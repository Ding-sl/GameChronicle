/** Below it, a control byte announces that many bytes, less one, to copy as they are. */
const LITERAL_LIMIT = 32;

/** Decompresses raw LZF data (no header, no checksum); its decompressed size is not recorded. */
export function lzf(src: Uint8Array): Uint8Array<ArrayBuffer> {
  let dst = new Uint8Array(src.length * 4);
  let i = 0;
  let o = 0;
  const check = (isValid: boolean) => {
    if (!isValid) throw new Error(`Malformed LZF data at ${i}`);
  };
  const makeRoom = (length: number) => {
    if (o + length <= dst.length) return;
    const larger = new Uint8Array(Math.max(dst.length * 2, o + length));
    larger.set(dst.subarray(0, o));
    dst = larger;
  };
  while (i < src.length) {
    const control = src[i++];
    if (control < LITERAL_LIMIT) {
      const length = control + 1;
      check(i + length <= src.length);
      makeRoom(length);
      dst.set(src.subarray(i, i + length), o);
      i += length;
      o += length;
      continue;
    }
    let length = control >> 5;
    check(i + (length === 7 ? 2 : 1) <= src.length);
    if (length === 7) length += src[i++];
    length += 2;
    let from = o - (((control & 31) << 8) | src[i++]) - 1;
    check(from >= 0);
    makeRoom(length);
    // Byte by byte: the source may overlap what is being written, which then repeats.
    for (let k = 0; k < length; k++) dst[o++] = dst[from++];
  }
  return dst.subarray(0, o);
}
