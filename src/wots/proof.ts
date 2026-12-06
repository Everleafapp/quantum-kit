import { bytes32, equalBytes, type BytesLike } from "../bytes.js";
import type { TreeContext } from "./chain.js";
import { checkLeaf } from "./keys.js";
import { HEIGHT } from "./params.js";
import { treeNode, type TreeLevels } from "./tree.js";
import { leafFromSignature } from "./verify.js";

/** The 12 siblings from a leaf up to the root, bottom first (path[h] = the sibling at height h). */
export function authPath(levels: TreeLevels, leaf: number): Uint8Array[] {
  checkLeaf(leaf);
  const p: Uint8Array[] = [];
  for (let h = 0; h < HEIGHT; h++) p.push(levels[h][(leaf >> h) ^ 1]);
  return p;
}

/** Hash a leaf up its authentication path (LeafVerifier.rootFromPath). */
export function rootFromPath(leafHash: BytesLike, leaf: number, path: BytesLike[], ctx: TreeContext): Uint8Array {
  checkLeaf(leaf);
  if (path.length !== HEIGHT) throw new Error("an authentication path has 12 hashes");
  let x = bytes32(leafHash);
  for (let h = 0; h < HEIGHT; h++) {
    const sib = bytes32(path[h]);
    const up = leaf >> (h + 1);
    x = (leaf >> h) & 1 ? treeNode(sib, x, ctx, h + 1, up) : treeNode(x, sib, ctx, h + 1, up);
  }
  return x;
}

/** Everything a verifier needs besides the digest and the tree context. */
export interface SignedLeaf {
  sig: BytesLike[] | BytesLike;
  leafIndex: number;
  authPath: BytesLike[];
}

/**
 * True if `sig` signs `digest` with leaf `leafIndex` of the tree whose root is `root` (LeafVerifier.verify). Returns
 * false, never throws, for a wrong signature or a leaf index out of range.
 */
export function verify(signed: SignedLeaf, digest: BytesLike, root: BytesLike, ctx: TreeContext): boolean {
  if (!Number.isInteger(signed.leafIndex) || signed.leafIndex < 0 || signed.leafIndex >= 1 << HEIGHT) return false;
  const leaf = leafFromSignature(signed.sig, digest, ctx, signed.leafIndex);
  return equalBytes(rootFromPath(leaf, signed.leafIndex, signed.authPath, ctx), bytes32(root));
}
