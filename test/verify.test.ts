import { test } from "node:test";
import assert from "node:assert/strict";
import { keccak256 } from "../src/wots/hash.js";
import { pubSeedOf } from "../src/wots/keys.js";
import { wotsLeaf, wotsSign } from "../src/wots/sign.js";
import { leafFromSignature } from "../src/wots/verify.js";

const seed = "0x" + "42".repeat(32);
const ctx = { pubSeed: pubSeedOf(seed), kind: 0, epoch: 2 };
const digest = keccak256(new Uint8Array([1, 2, 3]));

test("a valid signature recovers the signer's leaf", () => {
  for (const leaf of [0, 9, 4095]) {
    const sig = wotsSign(seed, ctx, leaf, digest);
    assert.deepEqual(leafFromSignature(sig, digest, ctx, leaf), wotsLeaf(seed, ctx, leaf));
  }
});

test("a tampered signature, digest, leaf index, kind or epoch recovers another leaf", () => {
  const sig = wotsSign(seed, ctx, 7, digest);
  const leaf = wotsLeaf(seed, ctx, 7);
  const bad = sig.slice();
  bad[5] = keccak256(bad[5]);
  assert.notDeepEqual(leafFromSignature(bad, digest, ctx, 7), leaf);
  assert.notDeepEqual(leafFromSignature(sig, keccak256(digest), ctx, 7), leaf);
  assert.notDeepEqual(leafFromSignature(sig, digest, ctx, 8), leaf);
  assert.notDeepEqual(leafFromSignature(sig, digest, { ...ctx, kind: 1 }, 7), leaf);
  assert.notDeepEqual(leafFromSignature(sig, digest, { ...ctx, epoch: 3 }, 7), leaf);
});

test("leaf index range is checked", () => {
  const sig = wotsSign(seed, ctx, 0, digest);
  assert.throws(() => leafFromSignature(sig, digest, ctx, 4096));
});
