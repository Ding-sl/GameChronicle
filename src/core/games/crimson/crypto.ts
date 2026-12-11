/**
 * The two ciphers of Crimson Desert files: ChaCha20 (saves, some archive files) and the
 * per-file key derived from the file name with Bob Jenkins' lookup3 hash. Written from the
 * public algorithm descriptions; see docs/crimson-desert.md.
 */

const rotl = (v: number, n: number) => ((v << n) | (v >>> (32 - n))) >>> 0;

function quarterRound(s: Uint32Array, a: number, b: number, c: number, d: number): void {
  s[a] = (s[a] + s[b]) >>> 0;
  s[d] = rotl(s[d] ^ s[a], 16);
  s[c] = (s[c] + s[d]) >>> 0;
  s[b] = rotl(s[b] ^ s[c], 12);
  s[a] = (s[a] + s[b]) >>> 0;
  s[d] = rotl(s[d] ^ s[a], 8);
  s[c] = (s[c] + s[d]) >>> 0;
  s[b] = rotl(s[b] ^ s[c], 7);
}

const SIGMA = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574];

/**
 * ChaCha20 (20 rounds) with a 32-byte key and a 16-byte IV whose first four bytes are the
 * block counter, as OpenSSL takes it. Encrypting and decrypting are the same operation.
 */
export function chacha20(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  if (key.length !== 32 || iv.length !== 16) throw new Error("ChaCha20 needs a 32-byte key and a 16-byte IV");
  const keyView = new DataView(key.buffer, key.byteOffset, 32);
  const ivView = new DataView(iv.buffer, iv.byteOffset, 16);
  const input = new Uint32Array(16);
  input.set(SIGMA);
  for (let i = 0; i < 8; i++) input[4 + i] = keyView.getUint32(i * 4, true);
  for (let i = 0; i < 4; i++) input[12 + i] = ivView.getUint32(i * 4, true);

  const out = new Uint8Array(data.length);
  const state = new Uint32Array(16);
  const block = new Uint8Array(64);
  const blockView = new DataView(block.buffer);
  for (let offset = 0; offset < data.length; offset += 64) {
    state.set(input);
    for (let round = 0; round < 10; round++) {
      quarterRound(state, 0, 4, 8, 12);
      quarterRound(state, 1, 5, 9, 13);
      quarterRound(state, 2, 6, 10, 14);
      quarterRound(state, 3, 7, 11, 15);
      quarterRound(state, 0, 5, 10, 15);
      quarterRound(state, 1, 6, 11, 12);
      quarterRound(state, 2, 7, 8, 13);
      quarterRound(state, 3, 4, 9, 14);
    }
    for (let i = 0; i < 16; i++) blockView.setUint32(i * 4, (state[i] + input[i]) >>> 0, true);
    const end = Math.min(64, data.length - offset);
    for (let i = 0; i < end; i++) out[offset + i] = data[offset + i] ^ block[i];
    input[12] = (input[12] + 1) >>> 0;
  }
  return out;
}

/** Bob Jenkins' lookup3 `hashlittle`, for byte strings. */
export function hashLittle(data: Uint8Array, initval: number): number {
  let length = data.length;
  let a = (0xdeadbeef + length + initval) >>> 0;
  let b = a;
  let c = a;
  const word = (i: number) => (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)) >>> 0;
  let k = 0;
  while (length > 12) {
    a = (a + word(k)) >>> 0;
    b = (b + word(k + 4)) >>> 0;
    c = (c + word(k + 8)) >>> 0;
    // mix
    a = (a - c) >>> 0; a = (a ^ rotl(c, 4)) >>> 0; c = (c + b) >>> 0;
    b = (b - a) >>> 0; b = (b ^ rotl(a, 6)) >>> 0; a = (a + c) >>> 0;
    c = (c - b) >>> 0; c = (c ^ rotl(b, 8)) >>> 0; b = (b + a) >>> 0;
    a = (a - c) >>> 0; a = (a ^ rotl(c, 16)) >>> 0; c = (c + b) >>> 0;
    b = (b - a) >>> 0; b = (b ^ rotl(a, 19)) >>> 0; a = (a + c) >>> 0;
    c = (c - b) >>> 0; c = (c ^ rotl(b, 4)) >>> 0; b = (b + a) >>> 0;
    length -= 12;
    k += 12;
  }
  if (length === 0) return c;
  const tail = new Uint8Array(12);
  tail.set(data.subarray(k));
  const t = (i: number) => (tail[i] | (tail[i + 1] << 8) | (tail[i + 2] << 16) | (tail[i + 3] << 24)) >>> 0;
  a = (a + t(0)) >>> 0;
  b = (b + t(4)) >>> 0;
  c = (c + t(8)) >>> 0;
  // final
  c = (c ^ b) >>> 0; c = (c - rotl(b, 14)) >>> 0;
  a = (a ^ c) >>> 0; a = (a - rotl(c, 11)) >>> 0;
  b = (b ^ a) >>> 0; b = (b - rotl(a, 25)) >>> 0;
  c = (c ^ b) >>> 0; c = (c - rotl(b, 16)) >>> 0;
  a = (a ^ c) >>> 0; a = (a - rotl(c, 4)) >>> 0;
  b = (b ^ a) >>> 0; b = (b - rotl(a, 14)) >>> 0;
  c = (c ^ b) >>> 0; c = (c - rotl(b, 24)) >>> 0;
  return c;
}

const NAME_HASH_SEED = 0x000c5ede;
const NAME_KEY_XOR = 0x60616263;
const NAME_KEY_DELTAS = [0, 0x0a0a0a0a, 0x0c0c0c0c, 0x06060606, 0x0e0e0e0e, 0x0a0a0a0a, 0x06060606, 0x02020202];

/** Decrypts an archive file stored encrypted (`.paloc`): key and IV come from its file name. */
export function decryptByName(data: Uint8Array, fileName: string): Uint8Array {
  const seed = hashLittle(new TextEncoder().encode(fileName.toLowerCase()), NAME_HASH_SEED);
  const key = new Uint8Array(32);
  const iv = new Uint8Array(16);
  const keyView = new DataView(key.buffer);
  const ivView = new DataView(iv.buffer);
  const base = (seed ^ NAME_KEY_XOR) >>> 0;
  NAME_KEY_DELTAS.forEach((delta, i) => keyView.setUint32(i * 4, (base ^ delta) >>> 0, true));
  for (let i = 0; i < 4; i++) ivView.setUint32(i * 4, seed, true);
  return chacha20(key, iv, data);
}
