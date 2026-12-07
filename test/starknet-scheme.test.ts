import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as sn from "../src/starknet/index.js";

const V = JSON.parse(readFileSync(new URL("../../test/vectors/starknet/leaf-account.json", import.meta.url), "utf8"));
const big = (x: string) => BigInt(x);

test("Poseidon matches Cairo's poseidon_hash and poseidon_hash_span", () => {
  for (const c of V.poseidon) assert.equal(sn.poseidonHash(big(c.x), big(c.y)), big(c.hash));
  for (const c of V.poseidon_many) assert.equal(sn.poseidonHashMany(c.values.map(big)), big(c.hash));
});

test("public seed, leaves and roots of the leaf account vectors", () => {
  for (const t of V.trees) {
    const tree = sn.buildTree(V.seed, t.epoch, V.height);
    assert.equal(tree.pubSeed, big(t.pubSeed));
    assert.deepEqual(tree.levels[0], t.leaves.map(big));
    assert.equal(sn.rootOf(tree), big(t.root));
  }
});

test("signatures equal the vectors and verify; tampering does not", () => {
  for (const c of V.signatures) {
    const t = V.trees.find((x: any) => x.epoch === c.epoch);
    const sig = c.signature.map(big);
    const ok = sn.verify(sig.slice(1, 1 + sn.LEN), big(c.digest), c.leaf, sig.slice(1 + sn.LEN), big(t.root), big(t.pubSeed), c.epoch);
    assert.ok(ok);
    assert.ok(!sn.verify(sig.slice(1, 1 + sn.LEN), big(c.digest) + 1n, c.leaf, sig.slice(1 + sn.LEN), big(t.root), big(t.pubSeed), c.epoch));
  }
});

test("the signer reproduces the vectors with its own ledger", () => {
  const tree = sn.buildTree(V.seed, 0, 4);
  const saved: sn.StarknetLedgerState[] = [];
  const s = new sn.StarknetLeafSigner(V.seed, tree, { epoch: 0, nextTx: 3, nextMsg: 0 }, (x) => saved.push(x));
  const c = V.signatures.find((x: any) => x.epoch === 0 && x.leaf === 3);
  assert.deepEqual(s.sign(c.digest).map((x) => "0x" + x.toString(16)), c.signature);
  assert.equal(s.state.nextTx, 4);
  const m = V.signatures.find((x: any) => x.leaf === 15);
  assert.deepEqual(s.sign(m.digest, "msg").map((x) => "0x" + x.toString(16)), m.signature);
  assert.throws(() => s.sign(1n, "msg"), /no message leaves/);
  assert.deepEqual(saved.at(-1), { epoch: 0, nextTx: 4, nextMsg: 16 });
});

test("the ledger never hands out a leaf twice and is saved first", () => {
  const tree = sn.buildTree(V.seed, 0, 4);
  let fail = false;
  const s = new sn.StarknetLeafSigner(V.seed, tree, { epoch: 0, nextTx: 13, nextMsg: 0 }, () => {
    if (fail) throw new Error("disk full");
  });
  assert.equal(Number(s.sign(5n)[0]), 13);
  fail = true;
  assert.throws(() => s.sign(6n), /disk full/);
  fail = false;
  s.syncChain(2);
  assert.equal(Number(s.sign(6n)[0]), 14);
  assert.throws(() => s.sign(7n), /no transaction leaves/);
  assert.throws(() => new sn.StarknetLeafSigner(V.seed, tree, { epoch: 1, nextTx: 0, nextMsg: 0 }, () => {}));
});

test("digits, tweaks and ranges", () => {
  assert.deepEqual(sn.digits(0n).slice(63), [3, 0xb, 1]);
  assert.throws(() => sn.digits(sn.P));
  assert.equal(sn.tweak(1n, sn.ADRS_CHAIN, 0, 0, 0, 0), 1n << 72n);
  assert.equal(sn.txLeaves(10), 960);
  assert.ok(sn.pubSeedOf(V.seed) < 1n << 176n);
  assert.equal(sn.shortString("VALID"), 0x56414c4944n);
});
