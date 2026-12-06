import { bytes32, type BytesLike } from "../bytes.js";
import { adrs, tweakHash, ADRS_LEAF } from "./hash.js";
import { chain, type TreeContext } from "./chain.js";
import { digits } from "./digits.js";
import { chainSecrets } from "./keys.js";
import { LEN, W } from "./params.js";

/** A WOTS+ signature: 67 chain values of 32 bytes, value i walked digit_i steps from sk_i. */
export type WotsSignature = Uint8Array[];

/** Compress the 67 chain ends into the leaf: H(pubSeed, adrs(1, kind, epoch, leaf), pk_0 || ... || pk_66). */
export function compressLeaf(pks: Uint8Array[], ctx: TreeContext, leaf: number): Uint8Array {
  if (pks.length !== LEN) throw new Error("expected 67 chain ends");
  return tweakHash(ctx.pubSeed, adrs(ADRS_LEAF, ctx.kind, ctx.epoch, leaf), ...pks);
}

/** The Merkle leaf of one one-time key: its compressed public key. Public; safe to share. */
export function wotsLeaf(seed: BytesLike, ctx: TreeContext, leaf: number): Uint8Array {
  const sks = chainSecrets(seed, ctx.kind, ctx.epoch, leaf);
  const pks = sks.map((sk, i) => chain(sk, 0, W - 1, ctx, leaf, i));
  return compressLeaf(pks, ctx, leaf);
}

/**
 * Sign a 32-byte digest with one leaf. ONE USE PER LEAF: a leaf that signs two different digests leaks enough to
 * forge a third. Record the leaf as used (durably) before releasing the signature.
 */
export function wotsSign(seed: BytesLike, ctx: TreeContext, leaf: number, digest: BytesLike): WotsSignature {
  const sks = chainSecrets(seed, ctx.kind, ctx.epoch, leaf);
  return digits(digest).map((d, i) => chain(sks[i], 0, d, ctx, leaf, i));
}

/** Parse a signature given as 67 words or as one 2,144-byte blob. */
export function toSignature(sig: BytesLike | BytesLike[]): WotsSignature {
  if (Array.isArray(sig)) {
    if (sig.length !== LEN) throw new Error("a signature has 67 words");
    return sig.map(bytes32);
  }
  const b = typeof sig === "string" ? bytes32Blob(sig) : sig;
  if (b.length !== LEN * 32) throw new Error("a signature is 2,144 bytes");
  const out: Uint8Array[] = [];
  for (let i = 0; i < LEN; i++) out.push(b.slice(32 * i, 32 * i + 32));
  return out;
}

function bytes32Blob(h: string): Uint8Array {
  const s = h.startsWith("0x") ? h.slice(2) : h;
  if (!/^[0-9a-fA-F]*$/.test(s) || s.length % 2) throw new Error("not a hex string");
  return Uint8Array.from(Buffer.from(s, "hex"));
}
