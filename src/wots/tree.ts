/**
 * The Merkle tree over 4,096 one-time keys (height 12). Node at height h, index j:
 *   node = H(pubSeed, adrs(2, kind, epoch, j, h), left || right)
 * The root is the only thing a Leaf Vault stores. Leaves 4080..4095 of a main tree are reserved for the vault's own
 * management calls (regrow, guardian), see RESERVED_START.
 */
import { bytes32, type BytesLike } from "../bytes.js";
import { adrs, tweakHash, ADRS_NODE } from "./hash.js";
import type { TreeContext } from "./chain.js";
import { HEIGHT, LEAVES } from "./params.js";
import { wotsLeaf } from "./sign.js";

/** levels[0] = the 4,096 leaves, levels[h] = the nodes at height h, levels[12] = [root]. */
export type TreeLevels = Uint8Array[][];

export function treeNode(left: Uint8Array, right: Uint8Array, ctx: TreeContext, height: number, index: number): Uint8Array {
  return tweakHash(ctx.pubSeed, adrs(ADRS_NODE, ctx.kind, ctx.epoch, index, height), left, right);
}

/** Hash 4,096 leaves up to the root. */
export function levelsFromLeaves(leaves: BytesLike[], ctx: TreeContext): TreeLevels {
  if (leaves.length !== LEAVES) throw new Error("a tree has 4,096 leaves");
  const levels: TreeLevels = [leaves.map(bytes32)];
  for (let h = 1; h <= HEIGHT; h++) {
    const prev = levels[h - 1];
    const cur: Uint8Array[] = [];
    for (let j = 0; j < prev.length / 2; j++) cur.push(treeNode(prev[2 * j], prev[2 * j + 1], ctx, h, j));
    levels.push(cur);
  }
  return levels;
}

/** All 4,096 leaves of one tree. About 4.1 million keccak calls; onProgress(done) runs every 256 leaves. */
export function buildLeaves(seed: BytesLike, ctx: TreeContext, onProgress?: (done: number) => void): Uint8Array[] {
  const leaves: Uint8Array[] = [];
  for (let i = 0; i < LEAVES; i++) {
    leaves.push(wotsLeaf(seed, ctx, i));
    if (onProgress && (i & 255) === 255) onProgress(i + 1);
  }
  return leaves;
}

/** Build a whole tree from a seed. Slow (tens of seconds): run it off any UI thread, and cache the leaves. */
export function buildTree(seed: BytesLike, ctx: TreeContext, onProgress?: (done: number) => void): TreeLevels {
  return levelsFromLeaves(buildLeaves(seed, ctx, onProgress), ctx);
}

export function rootOf(levels: TreeLevels): Uint8Array {
  return levels[HEIGHT][0];
}
