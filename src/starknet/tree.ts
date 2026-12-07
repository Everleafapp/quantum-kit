/**
 * The Merkle tree of one-time keys. levels[0] = the 2^h leaves, levels[h] = [root]. The tree is public: store it
 * next to the seed so signing does not rebuild it. Building is slow in JavaScript (about 1,100 Poseidon
 * permutations per leaf). The leaf account's own signer (leaf-account-starknet/signer) builds on worker threads.
 */
import { chainSecrets, pubSeedOf, seedFelt } from "./keys.js";
import { MAX_HEIGHT, MIN_HEIGHT, leafFromSecrets, treeNode } from "./scheme.js";

export interface LeafTree {
  pubSeed: bigint;
  epoch: number;
  height: number;
  levels: bigint[][];
}

function checkHeight(height: number): void {
  if (!Number.isInteger(height) || height < MIN_HEIGHT || height > MAX_HEIGHT) throw new Error(`height must be ${MIN_HEIGHT}..${MAX_HEIGHT}`);
}

/** One leaf (compressed public key) of the tree. */
export function leafAt(s: bigint, pubSeed: bigint, epoch: number, leaf: number): bigint {
  return leafFromSecrets(chainSecrets(s, epoch, leaf), pubSeed, epoch, leaf);
}

export function treeFromLeaves(leaves: bigint[], pubSeed: bigint, epoch: number): LeafTree {
  const height = Math.log2(leaves.length);
  checkHeight(height);
  const levels: bigint[][] = [leaves.slice()];
  for (let h = 1; h <= height; h++) {
    const prev = levels[h - 1];
    const cur: bigint[] = [];
    for (let j = 0; j < prev.length / 2; j++) cur.push(treeNode(prev[2 * j], prev[2 * j + 1], pubSeed, epoch, h, j));
    levels.push(cur);
  }
  return { pubSeed, epoch, height, levels };
}

/** Build a tree on this thread. */
export function buildTree(seed: Uint8Array | string, epoch: number, height: number, onProgress?: (done: number) => void): LeafTree {
  checkHeight(height);
  const s = seedFelt(seed);
  const pubSeed = pubSeedOf(seed);
  const leaves: bigint[] = [];
  for (let i = 0; i < 2 ** height; i++) {
    leaves.push(leafAt(s, pubSeed, epoch, i));
    if (onProgress && (i & 15) === 15) onProgress(i + 1);
  }
  return treeFromLeaves(leaves, pubSeed, epoch);
}

export function rootOf(t: LeafTree): bigint {
  return t.levels[t.height][0];
}

/** The h siblings from a leaf up to the root, bottom first. */
export function authPath(t: LeafTree, leaf: number): bigint[] {
  if (!Number.isInteger(leaf) || leaf < 0 || leaf >= 2 ** t.height) throw new Error("leaf out of range");
  const p: bigint[] = [];
  for (let h = 0; h < t.height; h++) p.push(t.levels[h][(leaf >> h) ^ 1]);
  return p;
}

/** JSON form of a tree (public data: leaves only; nodes are recomputed on load). */
export function treeToJson(t: LeafTree): string {
  return JSON.stringify({
    version: 1,
    pubSeed: "0x" + t.pubSeed.toString(16),
    epoch: t.epoch,
    height: t.height,
    root: "0x" + rootOf(t).toString(16),
    leaves: t.levels[0].map((x) => "0x" + x.toString(16)),
  });
}

export function treeFromJson(json: string): LeafTree {
  const o = JSON.parse(json);
  if (o.version !== 1) throw new Error("unknown tree file version");
  const t = treeFromLeaves(o.leaves.map((x: string) => BigInt(x)), BigInt(o.pubSeed), o.epoch);
  if (t.height !== o.height || rootOf(t) !== BigInt(o.root)) throw new Error("tree file does not match its root");
  return t;
}
