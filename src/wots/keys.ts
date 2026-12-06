/**
 * Key derivation from a 32-byte seed. The labels are fixed forever: changing one changes every key and root.
 *
 *   pubSeed = keccak256(seed || "everleaf/leafvault/v1/pubseed")          (also the factory salt)
 *   leafKey = keccak256(seed || "everleaf/leafvault/v1/<tree>/<leaf>")    tree = "<epoch>" main, "g<epoch>" guardian
 *   sk_i    = keccak256(leafKey || uint256(i))                            i = 0..66
 *
 * One seed belongs to one vault: the labels do not include the vault address.
 */
import { bytes32, concat, u256, utf8, type BytesLike } from "../bytes.js";
import { keccak256 } from "./hash.js";
import { KIND_MAIN, LEAVES, LEN } from "./params.js";

export const LABEL_PREFIX = "everleaf/leafvault/v1/";

/** The vault's public seed (also the CREATE2 salt the factory is given). */
export function pubSeedOf(seed: BytesLike): Uint8Array {
  return keccak256(concat(bytes32(seed), utf8(LABEL_PREFIX + "pubseed")));
}

export function treeLabel(kind: number, epoch: number): string {
  return kind === KIND_MAIN ? String(epoch) : "g" + String(epoch);
}

export function leafLabel(kind: number, epoch: number, leaf: number): string {
  return LABEL_PREFIX + treeLabel(kind, epoch) + "/" + String(leaf);
}

export function checkLeaf(leaf: number): void {
  if (!Number.isInteger(leaf) || leaf < 0 || leaf >= LEAVES) throw new Error("leaf index out of range (0..4095)");
}

/** The secret every chain of one leaf derives from. */
export function leafKey(seed: BytesLike, kind: number, epoch: number, leaf: number): Uint8Array {
  checkLeaf(leaf);
  return keccak256(concat(bytes32(seed), utf8(leafLabel(kind, epoch, leaf))));
}

/** The 67 chain secrets sk_0 .. sk_66 of one leaf. Secret: never log or send these. */
export function chainSecrets(seed: BytesLike, kind: number, epoch: number, leaf: number): Uint8Array[] {
  const lk = leafKey(seed, kind, epoch, leaf);
  const out: Uint8Array[] = [];
  for (let i = 0; i < LEN; i++) out.push(keccak256(concat(lk, u256(i))));
  return out;
}
