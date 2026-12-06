import { bytes32, type BytesLike } from "../bytes.js";
import { LEN1, LEN2, W } from "./params.js";

/**
 * The 67 base-16 digits a 32-byte digest is signed as: 64 message digits (high nibble first), then the 3 digits of
 * the checksum sum(15 - digit), most significant first. The checksum makes any forgery need a chain to run backwards.
 */
export function digits(digest: BytesLike): number[] {
  const d = bytes32(digest);
  const out: number[] = [];
  for (const byte of d) out.push(byte >> 4, byte & 15);
  let csum = 0;
  for (const x of out) csum += W - 1 - x;
  for (let j = LEN2 - 1; j >= 0; j--) out.push((csum >> (4 * j)) & 15);
  if (out.length !== LEN1 + LEN2) throw new Error("digit count");
  return out;
}
