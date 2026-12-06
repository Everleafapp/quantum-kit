/**
 * Signing for a vault: grow a tree from the seed, then sign execute batches (main tree) or recovery proposals
 * (guardian tree) through a leaf ledger, so no leaf is ever used twice.
 */
import { bytes32, bytesToHex, type BytesLike, type Hex } from "../bytes.js";
import type { TreeContext } from "../wots/chain.js";
import { pubSeedOf } from "../wots/keys.js";
import { KIND_GUARDIAN, KIND_MAIN, LEAVES, RESERVED_START } from "../wots/params.js";
import { authPath, verify } from "../wots/proof.js";
import { wotsSign } from "../wots/sign.js";
import { buildLeaves, levelsFromLeaves, rootOf, type TreeLevels } from "../wots/tree.js";
import { checkLeafForCalls } from "./actions.js";
import { executeDigest, recoverDigest, type VaultCall } from "./digest.js";
import { treeId, type LeafLedger } from "./ledger.js";

/** One grown tree: the seed it came from, its context and all its levels. Holds the seed: keep it in memory only. */
export interface Tree {
  seed: Uint8Array;
  ctx: TreeContext;
  levels: TreeLevels;
  root: Hex;
  /** Ledger id of this tree. */
  id: string;
}

export interface GrowOptions {
  kind?: number;
  epoch?: number;
  /** Leaves from an earlier build (public data, safe to cache) to skip the slow part. */
  leaves?: BytesLike[];
  onProgress?: (done: number) => void;
}

/** Grow tree (kind, epoch) of a seed. Without cached leaves this takes tens of seconds. */
export function growTree(seed: BytesLike, o: GrowOptions = {}): Tree {
  const s = bytes32(seed);
  const ctx = { pubSeed: pubSeedOf(s), kind: o.kind ?? KIND_MAIN, epoch: o.epoch ?? 0 };
  const leaves = o.leaves ?? buildLeaves(s, ctx, o.onProgress);
  const levels = levelsFromLeaves(leaves, ctx);
  return { seed: s, ctx, levels, root: bytesToHex(rootOf(levels)), id: treeId(ctx.pubSeed, ctx.kind, ctx.epoch) };
}

/**
 * The ledger key for a leaf. A main tree has two regions with their own counters on-chain (leaves 0..4079 and the
 * reserved 4080..4095), so they are kept apart in the ledger too: using a reserved leaf never skips normal ones.
 */
export function ledgerKey(tree: Tree, leaf: number): string {
  return tree.ctx.kind === KIND_MAIN && leaf >= RESERVED_START ? `${tree.id}/reserved` : tree.id;
}

/** The next unused leaf of a region (main, reserved or the guardian tree), at or above `minLeaf`. */
export async function nextLeaf(tree: Tree, ledger: LeafLedger, o: { reserved?: boolean; minLeaf?: number } = {}): Promise<number> {
  const start = o.reserved ? RESERVED_START : 0;
  return ledger.next(o.reserved ? `${tree.id}/reserved` : tree.id, Math.max(start, o.minLeaf ?? 0));
}

/** A signed execute batch: everything a relayer (or you) needs to submit it. */
export interface SignedExecute {
  chainId: number;
  vault: Hex;
  epoch: number;
  leafIndex: number;
  digest: Hex;
  sig: Hex[];
  authPath: Hex[];
  calls: VaultCall[];
  maxRelayFee: bigint;
  deadline: number;
}

export interface ExecuteRequest {
  chainId: number;
  vault: string;
  calls: VaultCall[];
  /** Most the relayer may be repaid, in wei (0 = you submit it yourself and pay your own gas). */
  maxRelayFee: bigint | number | string;
  /** Unix seconds. */
  deadline: number;
  /** The leaf to use. Default: the ledger's next free leaf at or above `minLeaf` (the vault's on-chain counter). */
  leafIndex?: number;
  minLeaf?: number;
  /** Pick the next reserved leaf (4080..4095; for regrow, setGuardian and cancelRecovery batches only). */
  reserved?: boolean;
}

/**
 * Sign a batch with the main tree. The leaf is claimed in the ledger first; the signature is checked against the
 * root before it is returned. The tree's epoch must be the vault's current epoch.
 */
export async function signExecute(tree: Tree, r: ExecuteRequest, ledger: LeafLedger): Promise<SignedExecute> {
  if (tree.ctx.kind !== KIND_MAIN) throw new Error("execute is signed with the main tree");
  const reserved = r.leafIndex !== undefined ? r.leafIndex >= RESERVED_START : !!r.reserved;
  const leaf = r.leafIndex ?? (await nextLeaf(tree, ledger, { reserved, minLeaf: r.minLeaf }));
  const end = reserved ? LEAVES : RESERVED_START;
  if (!Number.isInteger(leaf) || leaf < 0 || leaf >= end) throw new Error(reserved ? "no reserved leaves left" : "no signing leaves left in this tree: regrow it");
  checkLeafForCalls(r.vault, leaf, r.calls);
  const p = { chainId: r.chainId, vault: r.vault, epoch: tree.ctx.epoch, leafIndex: leaf, calls: r.calls, maxRelayFee: BigInt(r.maxRelayFee), deadline: r.deadline };
  const digest = executeDigest(p);
  await ledger.claim(ledgerKey(tree, leaf), leaf); // write-ahead: the leaf is spent from here on
  const sig = wotsSign(tree.seed, tree.ctx, leaf, digest);
  const path = authPath(tree.levels, leaf);
  if (!verify({ sig, leafIndex: leaf, authPath: path }, digest, tree.root, tree.ctx)) throw new Error("self-check failed: signature does not verify");
  return { chainId: r.chainId, vault: r.vault as Hex, epoch: tree.ctx.epoch, leafIndex: leaf, digest: bytesToHex(digest), sig: sig.map(bytesToHex), authPath: path.map(bytesToHex), calls: r.calls, maxRelayFee: p.maxRelayFee, deadline: r.deadline };
}

export interface SignedRecovery {
  chainId: number;
  vault: Hex;
  guardianEpoch: number;
  leafIndex: number;
  newRoot: Hex;
  digest: Hex;
  sig: Hex[];
  authPath: Hex[];
  maxRelayFee: bigint;
  deadline: number;
}

/** Sign a recovery proposal with the guardian tree (built for the vault's guardianEpoch). */
export async function signRecovery(
  guardian: Tree,
  r: { chainId: number; vault: string; newRoot: BytesLike; maxRelayFee: bigint | number | string; deadline: number; leafIndex?: number; minLeaf?: number },
  ledger: LeafLedger,
): Promise<SignedRecovery> {
  if (guardian.ctx.kind !== KIND_GUARDIAN) throw new Error("recovery is signed with the guardian tree");
  const leaf = r.leafIndex ?? (await nextLeaf(guardian, ledger, { minLeaf: r.minLeaf }));
  if (!Number.isInteger(leaf) || leaf < 0 || leaf >= LEAVES) throw new Error("no guardian leaves left");
  const p = { chainId: r.chainId, vault: r.vault, guardianEpoch: guardian.ctx.epoch, leafIndex: leaf, newRoot: r.newRoot, maxRelayFee: r.maxRelayFee, deadline: r.deadline };
  const digest = recoverDigest(p);
  await ledger.claim(ledgerKey(guardian, leaf), leaf);
  const sig = wotsSign(guardian.seed, guardian.ctx, leaf, digest);
  const path = authPath(guardian.levels, leaf);
  if (!verify({ sig, leafIndex: leaf, authPath: path }, digest, guardian.root, guardian.ctx)) throw new Error("self-check failed: signature does not verify");
  return { chainId: r.chainId, vault: r.vault as Hex, guardianEpoch: guardian.ctx.epoch, leafIndex: leaf, newRoot: bytesToHex(bytes32(r.newRoot)), digest: bytesToHex(digest), sig: sig.map(bytesToHex), authPath: path.map(bytesToHex), maxRelayFee: BigInt(r.maxRelayFee), deadline: r.deadline };
}
