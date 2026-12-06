import { test } from "node:test";
import assert from "node:assert/strict";
import { u256 } from "../src/bytes.js";
import { keccak256 } from "../src/wots/hash.js";
import { levelsFromLeaves, rootOf } from "../src/wots/tree.js";
import { authPath, rootFromPath, verify } from "../src/wots/proof.js";
import { pubSeedOf } from "../src/wots/keys.js";
import { wotsLeaf, wotsSign } from "../src/wots/sign.js";

const seed = "0x" + "77".repeat(32);
const ctx = { pubSeed: pubSeedOf(seed), kind: 1, epoch: 4 };
// A tree whose leaves 0, 1 and 4095 are real one-time keys; the rest are stand-ins (the tree math does not care).
const leaves = Array.from({ length: 4096 }, (_, i) => keccak256(u256(i)));
for (const i of [0, 1, 4095]) leaves[i] = wotsLeaf(seed, ctx, i);
const levels = levelsFromLeaves(leaves, ctx);
const root = rootOf(levels);

test("every auth path hashes back to the root", () => {
  for (const i of [0, 1, 2, 1000, 2047, 2048, 4080, 4095]) {
    assert.deepEqual(rootFromPath(leaves[i], i, authPath(levels, i), ctx), root);
  }
});

test("a wrong index with the right path misses the root", () => {
  assert.notDeepEqual(rootFromPath(leaves[1000], 1001, authPath(levels, 1000), ctx), root);
});

test("verify accepts a real signature and rejects tampering", () => {
  const digest = keccak256(new Uint8Array([7]));
  for (const i of [0, 1, 4095]) {
    const sig = wotsSign(seed, ctx, i, digest);
    assert.ok(verify({ sig, leafIndex: i, authPath: authPath(levels, i) }, digest, root, ctx));
    assert.ok(!verify({ sig, leafIndex: i, authPath: authPath(levels, i) }, keccak256(digest), root, ctx));
  }
  const sig = wotsSign(seed, ctx, 0, digest);
  assert.ok(!verify({ sig, leafIndex: 1, authPath: authPath(levels, 1) }, digest, root, ctx));
  assert.ok(!verify({ sig, leafIndex: 4096, authPath: authPath(levels, 0) }, digest, root, ctx));
});
