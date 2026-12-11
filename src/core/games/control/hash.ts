/**
 * The two 64-bit hashes of CONTROL Resonant's data (Remedy's Northlight engine), as
 * BigInt. See docs/control-resonant.md#world-facts.
 */

const MASK = (1n << 64n) - 1n;

/**
 * FNV-1a 64 with every byte OR 0x20 (a cheap case fold): the hash a fact record stores
 * next to its path.
 */
export function pathHash(text: string): bigint {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) {
    hash = ((hash ^ BigInt(byte | 0x20)) * 0x100000001b3n) & MASK;
  }
  return hash;
}

// CityHash64 1.1 (Google, MIT licence, see third-party/cityhash.txt), transcribed from
// city.cc.
const K0 = 0xc3a5c85c97cb3127n;
const K1 = 0xb492b66fbe98f273n;
const K2 = 0x9ae16a3b2f90404fn;
const KMUL = 0x9ddfea08eb382d69n;

const mul = (a: bigint, b: bigint) => (a * b) & MASK;
const add = (...values: bigint[]) => values.reduce((sum, v) => (sum + v) & MASK, 0n);
const rotate = (v: bigint, shift: bigint) => (shift === 0n ? v : ((v >> shift) | (v << (64n - shift))) & MASK);
const shiftMix = (v: bigint) => v ^ (v >> 47n);

function bswap(v: bigint): bigint {
  let out = 0n;
  for (let i = 0n; i < 8n; i++) out = (out << 8n) | ((v >> (i * 8n)) & 0xffn);
  return out;
}

function fetch64(s: Uint8Array, i: number): bigint {
  return new DataView(s.buffer, s.byteOffset + i, 8).getBigUint64(0, true);
}

function fetch32(s: Uint8Array, i: number): bigint {
  return BigInt(new DataView(s.buffer, s.byteOffset + i, 4).getUint32(0, true));
}

function hashLen16(u: bigint, v: bigint, m = KMUL): bigint {
  let a = mul(u ^ v, m);
  a ^= a >> 47n;
  let b = mul(v ^ a, m);
  b ^= b >> 47n;
  return mul(b, m);
}

function hashLen0to16(s: Uint8Array): bigint {
  const len = BigInt(s.length);
  if (s.length >= 8) {
    const m = add(K2, len * 2n);
    const a = add(fetch64(s, 0), K2);
    const b = fetch64(s, s.length - 8);
    const c = add(mul(rotate(b, 37n), m), a);
    const d = mul(add(rotate(a, 25n), b), m);
    return hashLen16(c, d, m);
  }
  if (s.length >= 4) {
    const m = add(K2, len * 2n);
    const a = fetch32(s, 0);
    return hashLen16(add(len, a << 3n), fetch32(s, s.length - 4), m);
  }
  if (s.length > 0) {
    const y = (BigInt(s[0]) + (BigInt(s[s.length >> 1]) << 8n)) & 0xffffffffn;
    const z = (len + (BigInt(s[s.length - 1]) << 2n)) & 0xffffffffn;
    return mul(shiftMix(mul(y, K2) ^ mul(z, K0)), K2);
  }
  return K2;
}

function hashLen17to32(s: Uint8Array): bigint {
  const m = add(K2, BigInt(s.length) * 2n);
  const a = mul(fetch64(s, 0), K1);
  const b = fetch64(s, 8);
  const c = mul(fetch64(s, s.length - 8), m);
  const d = mul(fetch64(s, s.length - 16), K2);
  return hashLen16(add(rotate(add(a, b), 43n), rotate(c, 30n), d), add(a, rotate(add(b, K2), 18n), c), m);
}

function hashLen33to64(s: Uint8Array): bigint {
  const len = s.length;
  const m = add(K2, BigInt(len) * 2n);
  let a = mul(fetch64(s, 0), K2);
  let b = fetch64(s, 8);
  const c = fetch64(s, len - 24);
  const d = fetch64(s, len - 32);
  const e = mul(fetch64(s, 16), K2);
  const f = mul(fetch64(s, 24), 9n);
  const g = fetch64(s, len - 8);
  const h = mul(fetch64(s, len - 16), m);
  const u = add(rotate(add(a, g), 43n), mul(add(rotate(b, 30n), c), 9n));
  const v = add(add(a, g) ^ d, f, 1n);
  const w = add(bswap(mul(add(u, v), m)), h);
  const x = add(rotate(add(e, f), 42n), c);
  const y = mul(add(bswap(mul(add(v, w), m)), g), m);
  const z = add(e, f, c);
  a = add(bswap(add(mul(add(x, z), m), y)), b);
  b = mul(shiftMix(add(mul(add(z, a), m), d, h)), m);
  return add(b, x);
}

function weakHashLen32WithSeeds(s: Uint8Array, i: number, seedA: bigint, seedB: bigint): [bigint, bigint] {
  const w = fetch64(s, i);
  const x = fetch64(s, i + 8);
  const y = fetch64(s, i + 16);
  const z = fetch64(s, i + 24);
  let a = add(seedA, w);
  let b = rotate(add(seedB, a, z), 21n);
  const c = a;
  a = add(a, x, y);
  b = add(b, rotate(a, 44n));
  return [add(a, z), add(b, c)];
}

export function cityHash64(s: Uint8Array): bigint {
  const len = s.length;
  if (len <= 16) return hashLen0to16(s);
  if (len <= 32) return hashLen17to32(s);
  if (len <= 64) return hashLen33to64(s);

  let x = fetch64(s, len - 40);
  let y = add(fetch64(s, len - 16), fetch64(s, len - 56));
  let z = hashLen16(add(fetch64(s, len - 48), BigInt(len)), fetch64(s, len - 24));
  let v = weakHashLen32WithSeeds(s, len - 64, BigInt(len), z);
  let w = weakHashLen32WithSeeds(s, len - 32, add(y, K1), x);
  x = add(mul(x, K1), fetch64(s, 0));

  let offset = 0;
  let remaining = (len - 1) & ~63;
  do {
    x = mul(rotate(add(x, y, v[0], fetch64(s, offset + 8)), 37n), K1);
    y = mul(rotate(add(y, v[1], fetch64(s, offset + 48)), 42n), K1);
    x ^= w[1];
    y = add(y, v[0], fetch64(s, offset + 40));
    z = mul(rotate(add(z, w[0]), 33n), K1);
    v = weakHashLen32WithSeeds(s, offset, mul(v[1], K1), add(x, w[0]));
    w = weakHashLen32WithSeeds(s, offset + 32, add(z, w[1]), add(y, fetch64(s, offset + 16)));
    [z, x] = [x, z];
    offset += 64;
    remaining -= 64;
  } while (remaining !== 0);
  return hashLen16(add(hashLen16(v[0], w[0]), mul(shiftMix(y), K1), z), add(hashLen16(v[1], w[1]), x));
}

/** Key of a world fact in a save: CityHash64 of its `wf_<16 hex>` name. */
export function factKey(wfName: string): bigint {
  return cityHash64(new TextEncoder().encode(wfName));
}
