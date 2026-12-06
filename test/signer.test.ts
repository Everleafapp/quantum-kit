import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verify } from "../src/wots/proof.js";
import { growTree, signExecute, signRecovery } from "../src/vault/signer.js";
import { FileLedger, MemoryLedger } from "../src/vault/ledger.js";
import { executeDigest } from "../src/vault/digest.js";
import { regrow, sendNative } from "../src/vault/actions.js";
import { cachedLeaves, vector } from "./helpers.js";

// The kit vector tree, grown from its cached public leaves (growing them from the seed takes about 30 s). The root
// check below proves the cache matches the seed's real tree.
const kit = vector("kit/wots.json");
const tree = growTree(kit.seed, { kind: 0, epoch: 0, leaves: cachedLeaves(0, 0) });
const vault = "0x" + "ee".repeat(20);
const to = "0x" + "22".repeat(20);

test("the grown tree has the kit vector root", () => {
  assert.equal(tree.root, kit.trees[0].root);
});

test("signExecute claims a leaf, signs, and the result verifies", async () => {
  const ledger = new MemoryLedger();
  const s = await signExecute(tree, { chainId: 56, vault, calls: [sendNative(to, 1n)], maxRelayFee: 0n, deadline: 2_000_000_000, minLeaf: 5 }, ledger);
  assert.equal(s.leafIndex, 5);
  assert.equal(s.digest, "0x" + Buffer.from(executeDigest({ ...s, epoch: 0 })).toString("hex"));
  assert.ok(verify({ sig: s.sig, leafIndex: 5, authPath: s.authPath }, s.digest, tree.root, tree.ctx));
  const s2 = await signExecute(tree, { chainId: 56, vault, calls: [], maxRelayFee: 0n, deadline: 2_000_000_000 }, ledger);
  assert.equal(s2.leafIndex, 6, "next leaf after the last claimed");
  await assert.rejects(signExecute(tree, { chainId: 56, vault, calls: [], maxRelayFee: 0n, deadline: 1, leafIndex: 5 }, ledger), /already used/);
});

test("reserved leaves only sign management calls", async () => {
  const ledger = new MemoryLedger();
  await assert.rejects(signExecute(tree, { chainId: 56, vault, calls: [sendNative(to, 1n)], maxRelayFee: 0n, deadline: 1, leafIndex: 4080 }, ledger), /reserved/);
  const s = await signExecute(tree, { chainId: 56, vault, calls: [regrow(vault, "0x" + "ab".repeat(32))], maxRelayFee: 0n, deadline: 1, leafIndex: 4080 }, ledger);
  assert.equal(s.leafIndex, 4080);
  await assert.rejects(signExecute(tree, { chainId: 56, vault, calls: [], maxRelayFee: 0n, deadline: 1, minLeaf: 4080 }, ledger), /no signing leaves/);
  // using a reserved leaf does not move the normal counter, and the next reserved one follows
  const n = await signExecute(tree, { chainId: 56, vault, calls: [sendNative(to, 1n)], maxRelayFee: 0n, deadline: 1 }, ledger);
  assert.equal(n.leafIndex, 0);
  const r = await signExecute(tree, { chainId: 56, vault, calls: [regrow(vault, "0x" + "ab".repeat(32))], maxRelayFee: 0n, deadline: 1, reserved: true }, ledger);
  assert.equal(r.leafIndex, 4081);
});

test("guardian recovery needs the guardian tree", async () => {
  await assert.rejects(signRecovery(tree, { chainId: 56, vault, newRoot: tree.root, maxRelayFee: 0, deadline: 1 }, new MemoryLedger()), /guardian tree/);
});

test("FileLedger persists claims and refuses reuse", async () => {
  const dir = mkdtempSync(join(tmpdir(), "qk-ledger-"));
  try {
    const path = join(dir, "sub", "ledger.json");
    const a = new FileLedger(path);
    await a.claim("t", 3);
    await a.claim("t", 1);
    const b = new FileLedger(path);
    assert.equal(await b.next("t"), 4);
    assert.equal(await b.next("t", 10), 10);
    assert.equal(await b.next("other"), 0);
    await assert.rejects(b.claim("t", 3), /already used/);
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).trees.t, [1, 3]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
