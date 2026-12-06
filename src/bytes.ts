/**
 * Byte helpers shared by every module. 32-byte values may be passed as Uint8Array or as 0x-prefixed hex.
 */

export type Hex = `0x${string}`;
export type BytesLike = Uint8Array | string;

const HEX_RE = /^(0x)?[0-9a-fA-F]*$/;

/** Decode hex (with or without 0x). Uint8Array input is returned as is. */
export function hexToBytes(h: BytesLike): Uint8Array {
  if (h instanceof Uint8Array) return h;
  if (typeof h !== "string" || !HEX_RE.test(h)) throw new Error("not a hex string");
  const s = h.startsWith("0x") ? h.slice(2) : h;
  if (s.length % 2) throw new Error("odd hex length");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return out;
}

/** Lower-case 0x hex of some bytes. */
export function bytesToHex(b: Uint8Array): Hex {
  let s = "0x";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s as Hex;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Exactly 32 bytes, from bytes or hex. */
export function bytes32(x: BytesLike): Uint8Array {
  const b = hexToBytes(x);
  if (b.length !== 32) throw new Error("expected 32 bytes");
  return b;
}

/** The 32-byte big-endian word of a non-negative integer below 2^256. */
export function u256(x: bigint | number | string): Uint8Array {
  let v = BigInt(x);
  if (v < 0n || v >= 1n << 256n) throw new Error("uint256 out of range");
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/** A 20-byte address, left-padded to a 32-byte ABI word. */
export function addressWord(a: BytesLike): Uint8Array {
  const b = hexToBytes(a);
  if (b.length !== 20) throw new Error("expected a 20-byte address");
  return concat(new Uint8Array(12), b);
}

/** Big-endian bytes to bigint. */
export function bytesToBigInt(b: Uint8Array): bigint {
  let v = 0n;
  for (const x of b) v = (v << 8n) | BigInt(x);
  return v;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
