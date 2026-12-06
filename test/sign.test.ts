import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex } from "../src/bytes.js";
import { pubSeedOf } from "../src/wots/keys.js";
import { toSignature, wotsLeaf, wotsSign } from "../src/wots/sign.js";
import { chainSecrets } from "../src/wots/keys.js";

const seed = "0x" + "0f".repeat(16) + "a5".repeat(16);
const ctx = { pubSeed: pubSeedOf(seed), kind: 0, epoch: 0 };

test("signing the zero digest reveals the chain secrets themselves for digit 0", () => {
  const sig = wotsSign(seed, ctx, 0, "0x" + "00".repeat(32));
  assert.equal(sig.length, 67);
  const sks = chainSecrets(seed, 0, 0, 0);
  for (let i = 0; i < 64; i++) assert.deepEqual(sig[i], sks[i]);
});

test("signatures are deterministic and differ by leaf and digest", () => {
  const d = "0x" + "12".repeat(32);
  assert.deepEqual(wotsSign(seed, ctx, 3, d), wotsSign(seed, ctx, 3, d));
  assert.notDeepEqual(wotsSign(seed, ctx, 3, d), wotsSign(seed, ctx, 4, d));
  assert.notDeepEqual(wotsSign(seed, ctx, 3, d), wotsSign(seed, ctx, 3, "0x" + "13".repeat(32)));
});

test("leaves depend on tree kind and epoch", () => {
  const a = bytesToHex(wotsLeaf(seed, ctx, 0));
  assert.notEqual(a, bytesToHex(wotsLeaf(seed, { ...ctx, kind: 1 }, 0)));
  assert.notEqual(a, bytesToHex(wotsLeaf(seed, { ...ctx, epoch: 1 }, 0)));
});

test("a signature parses from words or one blob", () => {
  const sig = wotsSign(seed, ctx, 0, "0x" + "34".repeat(32));
  const blob = "0x" + sig.map((w) => bytesToHex(w).slice(2)).join("");
  assert.deepEqual(toSignature(blob), sig);
  assert.deepEqual(toSignature(sig.map(bytesToHex)), sig);
  assert.throws(() => toSignature("0x1234"));
});
