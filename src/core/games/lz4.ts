/** Decodes one raw LZ4 block (no frame header) of known decompressed size. */
export function lz4Block(src: Uint8Array, size: number): Uint8Array {
  const dst = new Uint8Array(size);
  let i = 0;
  let o = 0;
  const check = (isValid: boolean) => {
    if (!isValid) throw new Error(`Malformed LZ4 block at ${i}`);
  };
  /** A length of 15 goes on in the next bytes. */
  const readLength = (start: number) => {
    let length = start;
    if (start !== 15) return length;
    let b;
    do {
      check(i < src.length);
      b = src[i++];
      length += b;
    } while (b === 255);
    return length;
  };
  while (i < src.length) {
    const token = src[i++];
    const literals = readLength(token >> 4);
    check(i + literals <= src.length && o + literals <= size);
    dst.set(src.subarray(i, i + literals), o);
    i += literals;
    o += literals;
    if (i >= src.length) break; // the last sequence has literals only
    check(i + 2 <= src.length);
    const distance = src[i] | (src[i + 1] << 8);
    i += 2;
    const length = readLength(token & 15) + 4;
    check(distance > 0 && distance <= o && o + length <= size);
    let from = o - distance;
    if (distance >= length) {
      dst.copyWithin(o, from, from + length);
      o += length;
    } else {
      // Overlapping match: copy byte by byte so it repeats.
      for (let k = 0; k < length; k++) dst[o++] = dst[from++];
    }
  }
  if (o !== size) throw new Error(`LZ4 block decoded to ${o} bytes, expected ${size}`);
  return dst;
}
