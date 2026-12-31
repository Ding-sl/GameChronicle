/** MD5 (RFC 1321): the checksum the game puts before each part of its save. */

const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const SINES = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
const BLOCK_SIZE = 64;

function addBlock(state: Int32Array, words: Int32Array): void {
  let [a, b, c, d] = state;
  for (let i = 0; i < 64; i++) {
    const round = i >> 4;
    let mix: number;
    let at: number;
    if (round === 0) {
      mix = (b & c) | (~b & d);
      at = i;
    } else if (round === 1) {
      mix = (d & b) | (~d & c);
      at = (5 * i + 1) & 15;
    } else if (round === 2) {
      mix = b ^ c ^ d;
      at = (3 * i + 5) & 15;
    } else {
      mix = c ^ (b | ~d);
      at = (7 * i) & 15;
    }
    const sum = (a + mix + SINES[i] + words[at]) | 0;
    const shift = SHIFTS[round * 4 + (i & 3)];
    a = d;
    d = c;
    c = b;
    b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
  }
  state[0] += a;
  state[1] += b;
  state[2] += c;
  state[3] += d;
}

/** In lower-case hexadecimal. */
export function md5(bytes: Uint8Array): string {
  const state = Int32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476);
  const words = new Int32Array(BLOCK_SIZE / 4);
  const wholeSize = bytes.length - (bytes.length % BLOCK_SIZE);
  const rest = bytes.subarray(wholeSize);
  const tail = new Uint8Array(rest.length + 9 > BLOCK_SIZE ? 2 * BLOCK_SIZE : BLOCK_SIZE);
  tail.set(rest);
  tail[rest.length] = 0x80;
  const tailView = new DataView(tail.buffer);
  tailView.setUint32(tail.length - 8, (bytes.length * 8) >>> 0, true);
  tailView.setUint32(tail.length - 4, Math.floor(bytes.length / 2 ** 29), true);

  const add = (data: Uint8Array, size: number) => {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let at = 0; at < size; at += BLOCK_SIZE) {
      for (let i = 0; i < words.length; i++) words[i] = view.getInt32(at + i * 4, true);
      addBlock(state, words);
    }
  };
  add(bytes, wholeSize);
  add(tail, tail.length);
  return toHex(new Uint8Array(state.buffer));
}

export const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
