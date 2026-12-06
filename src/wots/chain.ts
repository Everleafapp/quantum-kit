import { keccak256, adrs, ADRS_CHAIN } from "./hash.js";
import { W } from "./params.js";

/** Which tree a hash belongs to: the vault's public seed, the tree kind (0 main, 1 guardian) and the tree's epoch. */
export interface TreeContext {
  pubSeed: Uint8Array;
  kind: number;
  epoch: number;
}

/**
 * Walk chain `chainIndex` of leaf `leaf` from step `start` for `steps` steps. Step s computes
 * x = H(pubSeed, adrs(0, kind, epoch, leaf, chainIndex, s), x). Walking from 0 to 15 gives the chain's public end.
 */
export function chain(x: Uint8Array, start: number, steps: number, ctx: TreeContext, leaf: number, chainIndex: number): Uint8Array {
  if (start < 0 || steps < 0 || start + steps > W - 1) throw new Error("chain step out of range");
  if (steps === 0) return x;
  const buf = new Uint8Array(96);
  buf.set(ctx.pubSeed, 0);
  buf.set(adrs(ADRS_CHAIN, ctx.kind, ctx.epoch, leaf, chainIndex, 0), 32);
  let v = x;
  for (let s = start; s < start + steps; s++) {
    buf[44] = (s >>> 8) & 0xff;
    buf[45] = s & 0xff;
    buf.set(v, 64);
    v = keccak256(buf);
  }
  return v;
}
