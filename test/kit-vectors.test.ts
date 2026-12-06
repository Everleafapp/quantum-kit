import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex, hexToBytes } from "../src/bytes.js";
import * as W from "../src/wots/index.js";
import { vector } from "./helpers.js";

const v = vector("kit/wots.json");
const hex = bytesToHex;

test("kit vectors: the seed gives the stored public seed", () => {
  assert.equal(hex(W.pubSeedOf(v.seed)), v.pubSeed);
});

test("kit vectors: signatures and leaves reproduce, and verify against the stored roots", () => {
  for (const t of v.trees) {
    const ctx = { pubSeed: hexToBytes(v.pubSeed), kind: t.kind, epoch: t.epoch };
    for (const s of t.signatures) {
      assert.deepEqual(W.wotsSign(v.seed, ctx, s.leafIndex, s.digest).map(hex), s.sig);
      assert.equal(hex(W.wotsLeaf(v.seed, ctx, s.leafIndex)), s.leafHash);
      assert.ok(W.verify({ sig: s.sig, leafIndex: s.leafIndex, authPath: s.authPath }, s.digest, t.root, ctx));
    }
  }
});
