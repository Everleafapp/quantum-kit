/**
 * The leaf ledger. A WOTS+ leaf that signs two different messages gives enough away to forge a third, so every leaf
 * signs at most once, ever. The rule: record "leaf N is used" durably BEFORE a signature exists, and never offer that
 * leaf again, even if the transaction later fails or is never sent (a signature that left the machine is public).
 *
 * The kit's signers take a ledger and call claim() first. Bring your own (a database row with a unique key, a hardware
 * counter) or use FileLedger for a single machine.
 */
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { dirname } from "node:path";

export interface LeafLedger {
  /** Durably mark `leaf` of `tree` used. Must throw if it was already claimed. Resolve only once it is stored. */
  claim(tree: string, leaf: number): Promise<void>;
  /** The lowest leaf at or above `from` never claimed in `tree` (claims are taken in increasing order). */
  next(tree: string, from?: number): Promise<number>;
}

/** Ledger id of one tree: "<first 16 hex of the public seed>/<kind>/<epoch>". The same seed gives the same trees on every chain. */
export function treeId(pubSeed: Uint8Array, kind: number, epoch: number): string {
  let h = "";
  for (const b of pubSeed.subarray(0, 8)) h += b.toString(16).padStart(2, "0");
  return `${h}/${kind}/${epoch}`;
}

/** In-memory ledger, for tests and short-lived scripts. Not durable. */
export class MemoryLedger implements LeafLedger {
  private used = new Map<string, Set<number>>();
  async claim(tree: string, leaf: number): Promise<void> {
    const s = this.used.get(tree) ?? new Set<number>();
    if (s.has(leaf)) throw new Error(`leaf ${leaf} of ${tree} was already used`);
    s.add(leaf);
    this.used.set(tree, s);
  }
  async next(tree: string, from = 0): Promise<number> {
    const s = this.used.get(tree);
    const max = s && s.size ? Math.max(...s) + 1 : 0;
    return Math.max(from, max);
  }
}

/**
 * A JSON file ledger with write-then-rename and fsync, for one machine. Stores only public data (tree ids and leaf
 * numbers). Keep it next to your phrase backup routine: after restoring on a new machine, skip ahead by a safety gap.
 */
export class FileLedger implements LeafLedger {
  constructor(readonly path: string) {}

  private read(): Record<string, number[]> {
    if (!existsSync(this.path)) return {};
    const j = JSON.parse(readFileSync(this.path, "utf8"));
    if (!j || typeof j !== "object" || typeof j.trees !== "object") throw new Error("not a leaf ledger file");
    return j.trees;
  }

  private write(trees: Record<string, number[]>): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = this.path + ".tmp";
    const fd = openSync(tmp, "w", 0o600);
    try {
      writeSync(fd, JSON.stringify({ version: 1, note: "Everleaf Quantum Kit leaf ledger: used one-time leaves. Never delete.", trees }, null, 1) + "\n");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, this.path);
  }

  async claim(tree: string, leaf: number): Promise<void> {
    const trees = this.read();
    const list = trees[tree] ?? [];
    if (list.includes(leaf)) throw new Error(`leaf ${leaf} of ${tree} was already used`);
    trees[tree] = [...list, leaf].sort((a, b) => a - b);
    this.write(trees);
  }

  async next(tree: string, from = 0): Promise<number> {
    const list = this.read()[tree] ?? [];
    return Math.max(from, list.length ? list[list.length - 1] + 1 : 0);
  }
}
