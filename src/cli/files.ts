/**
 * The files the CLI keeps in a vault directory:
 *   phrase.txt                 the 24-word phrase (secret, mode 0600; better: on paper only, then delete the file)
 *   tree-<kind>-<epoch>.json   a tree's public leaves and root, so signing does not rebuild it
 *   vault.json                 public facts: public seed, first root, vault address
 *   ledger.json                used leaves (public; never delete)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bytesToHex, equalBytes, hexToBytes } from "../bytes.js";
import { wotsLeaf } from "../wots/sign.js";
import { LEAVES } from "../wots/params.js";
import { growTree, type Tree } from "../vault/signer.js";
import { phraseToSeed } from "../vault/seed.js";
import { UsageError } from "./util.js";

export const kindName = (k: number) => (k === 0 ? "main" : "guardian");
export function parseKind(v: string | undefined): number {
  if (v === undefined || v === "main") return 0;
  if (v === "guardian") return 1;
  throw new UsageError("--kind is main or guardian");
}

export const treeFile = (dir: string, kind: number, epoch: number) => join(dir, `tree-${kind}-${epoch}.json`);

export function readSeed(phraseFile: string): Uint8Array {
  if (!existsSync(phraseFile)) throw new UsageError(`no phrase file at ${phraseFile}`);
  try {
    return phraseToSeed(readFileSync(phraseFile, "utf8"));
  } catch (e) {
    throw new UsageError(`${phraseFile}: ${(e as Error).message}`);
  }
}

export interface TreeFileData {
  kind: number;
  epoch: number;
  pubSeed: string;
  root: string;
  leaves: string[];
}

export function writeTreeFile(dir: string, t: Tree): string {
  const path = treeFile(dir, t.ctx.kind, t.ctx.epoch);
  const data: TreeFileData = { kind: t.ctx.kind, epoch: t.ctx.epoch, pubSeed: bytesToHex(t.ctx.pubSeed), root: t.root, leaves: t.levels[0].map(bytesToHex) };
  writeFileSync(path, JSON.stringify(data) + "\n");
  return path;
}

/**
 * Load a tree from its file and check it belongs to this seed: the public seed must match and 16 leaves (the first,
 * the last and 14 random ones) are recomputed from the seed. A wrong file can never produce a wrong root unnoticed.
 */
export function loadTree(dir: string, seed: Uint8Array, kind: number, epoch: number): Tree {
  const path = treeFile(dir, kind, epoch);
  if (!existsSync(path)) throw new UsageError(`no ${kindName(kind)} tree for epoch ${epoch} in ${dir}: run "quantum-kit keygen --dir ${dir} --kind ${kindName(kind)} --epoch ${epoch}" first`);
  const d = JSON.parse(readFileSync(path, "utf8")) as TreeFileData;
  if (d.kind !== kind || d.epoch !== epoch || !Array.isArray(d.leaves) || d.leaves.length !== LEAVES) throw new UsageError(`${path} is not a tree file for ${kindName(kind)} epoch ${epoch}`);
  const t = growTree(seed, { kind, epoch, leaves: d.leaves });
  if (bytesToHex(t.ctx.pubSeed) !== d.pubSeed.toLowerCase()) throw new UsageError(`${path} belongs to another phrase`);
  const spot = new Set([0, LEAVES - 1]);
  while (spot.size < 16) spot.add(Math.floor(Math.random() * LEAVES));
  for (const i of spot) {
    if (!equalBytes(wotsLeaf(seed, t.ctx, i), hexToBytes(d.leaves[i]))) throw new UsageError(`${path} does not match this phrase (leaf ${i})`);
  }
  if (t.root !== d.root.toLowerCase()) throw new UsageError(`${path}: stored root does not match its leaves`);
  return t;
}
