/**
 * Hash primitives of the Leaf Vault scheme.
 *
 * Every hash is a tweakable hash H(pubSeed, adrs, data) = keccak256(pubSeed || adrs || data), where adrs is one
 * 32-byte big-endian word:
 *
 *   adrs = type << 248 | kind << 240 | epoch << 208 | a << 176 | b << 160 | c << 144
 *     type 0  chain step   a = leaf, b = chain (0..66), c = step (0..14)
 *     type 1  leaf         a = leaf                       data = the 67 chain ends
 *     type 2  tree node    a = node index at its height, b = height (1..12)
 *   kind 0 = main tree, 1 = guardian tree; epoch = the tree's number.
 *
 * This is exactly what LeafVerifier.sol computes on-chain.
 */
import { keccak_256 } from "@noble/hashes/sha3.js";
import { concat } from "../bytes.js";

export const ADRS_CHAIN = 0;
export const ADRS_LEAF = 1;
export const ADRS_NODE = 2;

/** keccak256 (the Ethereum variant, not SHA3-256). */
export function keccak256(data: Uint8Array): Uint8Array {
  return keccak_256(data);
}

function checkUint(name: string, v: number, bits: number): void {
  if (!Number.isInteger(v) || v < 0 || v >= 2 ** bits) throw new Error(`${name} out of range`);
}

/** The 32-byte address word of one hash call. */
export function adrs(type: number, kind: number, epoch: number, a = 0, b = 0, c = 0): Uint8Array {
  checkUint("type", type, 8);
  checkUint("kind", kind, 8);
  checkUint("epoch", epoch, 32);
  checkUint("a", a, 32);
  checkUint("b", b, 16);
  checkUint("c", c, 16);
  const o = new Uint8Array(32);
  o[0] = type;
  o[1] = kind;
  o[2] = (epoch >>> 24) & 0xff;
  o[3] = (epoch >>> 16) & 0xff;
  o[4] = (epoch >>> 8) & 0xff;
  o[5] = epoch & 0xff;
  o[6] = (a >>> 24) & 0xff;
  o[7] = (a >>> 16) & 0xff;
  o[8] = (a >>> 8) & 0xff;
  o[9] = a & 0xff;
  o[10] = (b >>> 8) & 0xff;
  o[11] = b & 0xff;
  o[12] = (c >>> 8) & 0xff;
  o[13] = c & 0xff;
  return o;
}

/** H(pubSeed, adrs, data) = keccak256(pubSeed || adrs || data). */
export function tweakHash(pubSeed: Uint8Array, address: Uint8Array, ...data: Uint8Array[]): Uint8Array {
  return keccak256(concat(pubSeed, address, ...data));
}
