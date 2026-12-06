import { test } from "node:test";
import assert from "node:assert/strict";
import { u256 } from "../src/bytes.js";
import { keccak256 } from "../src/wots/hash.js";
import { levelsFromLeaves, rootOf, treeNode } from "../src/wots/tree.js";

const ctx = { pubSeed: keccak256(new Uint8Array([9])), kind: 0, epoch: 0 };
const leaves = Array.from({ length: 4096 }, (_, i) => keccak256(u256(i)));

test("levels shrink by half up to one root", () => {
  const levels = levelsFromLeaves(leaves, ctx);
  assert.equal(levels.length, 13);
  assert.equal(levels[1].length, 2048);
  assert.equal(levels[12].length, 1);
  assert.deepEqual(levels[1][0], treeNode(leaves[0], leaves[1], ctx, 1, 0));
  assert.deepEqual(rootOf(levels), treeNode(levels[11][0], levels[11][1], ctx, 12, 0));
});

test("the root depends on every leaf and on the tree context", () => {
  const root = rootOf(levelsFromLeaves(leaves, ctx));
  const changed = leaves.slice();
  changed[4095] = keccak256(changed[4095]);
  assert.notDeepEqual(rootOf(levelsFromLeaves(changed, ctx)), root);
  assert.notDeepEqual(rootOf(levelsFromLeaves(leaves, { ...ctx, epoch: 1 })), root);
  assert.throws(() => levelsFromLeaves(leaves.slice(1), ctx));
});
