import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex, concat, u256, utf8 } from "../src/bytes.js";
import { keccak256 } from "../src/wots/hash.js";
import { chainSecrets, leafKey, leafLabel, pubSeedOf } from "../src/wots/keys.js";
import { chain } from "../src/wots/chain.js";

const seed = "0x" + "0f".repeat(16) + "a5".repeat(16);

test("labels: main trees by epoch, guardian trees with a g", () => {
  assert.equal(leafLabel(0, 0, 0), "everleaf/leafvault/v1/0/0");
  assert.equal(leafLabel(0, 3, 77), "everleaf/leafvault/v1/3/77");
  assert.equal(leafLabel(1, 1, 5), "everleaf/leafvault/v1/g1/5");
});

test("pubSeed and leaf keys are keccak of seed || label", () => {
  assert.deepEqual(pubSeedOf(seed), keccak256(concat(new Uint8Array(Buffer.from(seed.slice(2), "hex")), utf8("everleaf/leafvault/v1/pubseed"))));
  assert.throws(() => leafKey(seed, 0, 0, 4096));
  assert.throws(() => leafKey(seed, 0, 0, -1));
});

test("67 chain secrets, sk_i = keccak(leafKey || i)", () => {
  const sks = chainSecrets(seed, 0, 0, 1);
  assert.equal(sks.length, 67);
  assert.equal(bytesToHex(sks[66]), bytesToHex(keccak256(concat(leafKey(seed, 0, 0, 1), u256(66)))));
  assert.equal(new Set(sks.map(bytesToHex)).size, 67);
});

test("a chain walked in two parts equals one walk", () => {
  const ctx = { pubSeed: pubSeedOf(seed), kind: 0, epoch: 0 };
  const x = chainSecrets(seed, 0, 0, 0)[0];
  const whole = chain(x, 0, 15, ctx, 0, 0);
  const part = chain(chain(x, 0, 6, ctx, 0, 0), 6, 9, ctx, 0, 0);
  assert.deepEqual(part, whole);
  assert.deepEqual(chain(x, 4, 0, ctx, 0, 0), x);
  assert.throws(() => chain(x, 10, 6, ctx, 0, 0));
});
