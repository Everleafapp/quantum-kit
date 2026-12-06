import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex, hexToBytes } from "../src/bytes.js";
import * as W from "../src/wots/index.js";
import { vector } from "./helpers.js";

const wots = vector("reference/wots.json");
const tree = vector("reference/tree.json");
const hex = bytesToHex;

test("parameters match the vector files", () => {
  assert.deepEqual(wots.params, { n: W.N, w: W.W, len1: W.LEN1, len2: W.LEN2, len: W.LEN, height: W.HEIGHT, reservedStart: W.RESERVED_START });
});

test("keccak256 matches the reference", () => {
  for (const c of wots.keccak) assert.equal(hex(W.keccak256(hexToBytes(c.in))), c.out);
});

test("pubSeed, labels, leaf keys, digits, signatures and leaves match byte for byte", () => {
  assert.equal(hex(W.pubSeedOf(wots.seed)), wots.pubSeed);
  for (const c of wots.cases) {
    const ctx = { pubSeed: hexToBytes(wots.pubSeed), kind: c.kind, epoch: c.epoch };
    assert.equal(W.leafLabel(c.kind, c.epoch, c.leaf), c.label);
    assert.equal(hex(W.leafKey(c.seed, c.kind, c.epoch, c.leaf)), c.leafKey);
    assert.deepEqual(W.digits(c.digest), c.digits);
    assert.deepEqual(W.wotsSign(c.seed, ctx, c.leaf, c.digest).map(hex), c.sig);
    assert.equal(hex(W.wotsLeaf(c.seed, ctx, c.leaf)), c.leafHash);
    assert.equal(hex(W.leafFromSignature(c.sig, c.digest, ctx, c.leaf)), c.leafHash);
  }
});

test("reference auth paths hash to the reference root", () => {
  const ctx = { pubSeed: hexToBytes(tree.pubSeed), kind: 0, epoch: 0 };
  for (const [i, p] of Object.entries<string[]>(tree.paths)) {
    assert.equal(hex(W.rootFromPath(tree.leaves[i], Number(i), p, ctx)), tree.root);
  }
  assert.equal(hex(W.wotsLeaf(tree.seed, ctx, 1000)), tree.leaves["1000"]);
});

test("the reference signed batch: same signature, and it verifies against the root", () => {
  const ctx = { pubSeed: hexToBytes(tree.pubSeed), kind: 0, epoch: 0 };
  const s = tree.signed;
  assert.deepEqual(W.wotsSign(tree.seed, ctx, s.leafIndex, s.digest).map(hex), s.sig);
  assert.ok(W.verify({ sig: s.sig, leafIndex: s.leafIndex, authPath: tree.paths[String(s.leafIndex)] }, s.digest, tree.root, ctx));
});

test("full 4,096-leaf reference tree (FULL=1, about 30 s)", { skip: !process.env.FULL }, () => {
  const ctx = { pubSeed: hexToBytes(tree.pubSeed), kind: 0, epoch: 0 };
  const levels = W.buildTree(tree.seed, ctx);
  assert.equal(hex(W.rootOf(levels)), tree.root);
  for (const i of Object.keys(tree.paths)) assert.deepEqual(W.authPath(levels, Number(i)).map(hex), tree.paths[i]);
});
