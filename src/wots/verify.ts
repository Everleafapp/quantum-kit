import { type BytesLike } from "../bytes.js";
import { chain, type TreeContext } from "./chain.js";
import { digits } from "./digits.js";
import { checkLeaf } from "./keys.js";
import { compressLeaf, toSignature } from "./sign.js";
import { W } from "./params.js";

/**
 * The leaf a signature recovers for `digest`: each chain is finished from its signed position to step 15 and the ends
 * are compressed. Equals the signer's real leaf only for a valid signature (LeafVerifier.leafFromSig). Never throws on
 * a wrong signature; a wrong one simply yields another leaf.
 */
export function leafFromSignature(sig: BytesLike | BytesLike[], digest: BytesLike, ctx: TreeContext, leaf: number): Uint8Array {
  checkLeaf(leaf);
  const s = toSignature(sig);
  const pks = digits(digest).map((d, i) => chain(s[i], d, W - 1 - d, ctx, leaf, i));
  return compressLeaf(pks, ctx, leaf);
}
