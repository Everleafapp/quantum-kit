/**
 * Signing for the Starknet leaf account, without starknet.js: give it the transaction hash (or SNIP-12 message hash)
 * and it returns the account signature [leaf, sig_0 .. sig_65, path_0 .. path_(h-1)].
 *
 * ONE SIGNATURE PER LEAF. The ledger hands out each leaf once and is saved (by your `save` callback) before the
 * signature is made. Transaction leaves count up from 0; message leaves are the top sixteenth of the tree.
 */
import { chainSecrets, seedFelt } from "./keys.js";
import { felt, signWithSecrets, txLeaves } from "./scheme.js";
import { authPath, rootOf, type LeafTree } from "./tree.js";

export interface StarknetLedgerState {
  epoch: number;
  nextTx: number;
  nextMsg: number;
}

export type StarknetLeafKind = "tx" | "msg";

export class StarknetLeafSigner {
  readonly #s: bigint;
  readonly tree: LeafTree;
  #state: StarknetLedgerState;
  readonly #save: (s: StarknetLedgerState) => void;

  constructor(seed: Uint8Array | string, tree: LeafTree, state: StarknetLedgerState, save: (s: StarknetLedgerState) => void) {
    if (state.epoch !== tree.epoch) throw new Error("the ledger and the tree are for different epochs");
    this.#s = seedFelt(seed);
    this.tree = tree;
    this.#state = { ...state };
    this.#save = save;
  }

  get root(): bigint {
    return rootOf(this.tree);
  }

  get state(): StarknetLedgerState {
    return { ...this.#state };
  }

  /** Never go below what the chain already used (read `next_leaf` from the account). */
  syncChain(nextLeaf: number): void {
    const s = { ...this.#state, nextTx: Math.max(this.#state.nextTx, nextLeaf) };
    this.#save(s);
    this.#state = s;
  }

  /** Sign a felt hash with the next leaf of a kind. */
  sign(hash: bigint | string, kind: StarknetLeafKind = "tx"): bigint[] {
    const digest = felt(hash);
    const h = this.tree.height;
    const s = { ...this.#state };
    let leaf: number;
    if (kind === "tx") {
      leaf = s.nextTx;
      if (leaf >= txLeaves(h)) throw new Error("no transaction leaves left: rotate the account to a new tree");
      s.nextTx = leaf + 1;
    } else {
      leaf = Math.max(s.nextMsg, txLeaves(h));
      if (leaf >= 2 ** h) throw new Error("no message leaves left: rotate the account to a new tree");
      s.nextMsg = leaf + 1;
    }
    this.#save(s);
    this.#state = s;
    const t = this.tree;
    return [BigInt(leaf), ...signWithSecrets(chainSecrets(this.#s, t.epoch, leaf), digest, t.pubSeed, t.epoch, leaf), ...authPath(t, leaf)];
  }
}
