import { test } from "node:test";
import assert from "node:assert/strict";
import { digits } from "../src/wots/digits.js";
import { LEN } from "../src/wots/params.js";

test("all-zero digest: 64 zeros, checksum 960 = 0x3c0", () => {
  const d = digits("0x" + "00".repeat(32));
  assert.equal(d.length, LEN);
  assert.deepEqual(d.slice(0, 64), new Array(64).fill(0));
  assert.deepEqual(d.slice(64), [3, 12, 0]);
});

test("all-ones digest: 64 fifteens, checksum 0", () => {
  const d = digits("0x" + "ff".repeat(32));
  assert.deepEqual(d.slice(0, 64), new Array(64).fill(15));
  assert.deepEqual(d.slice(64), [0, 0, 0]);
});

test("high nibble first", () => {
  const d = digits("0xa5" + "00".repeat(31));
  assert.deepEqual(d.slice(0, 3), [10, 5, 0]);
  // checksum = (15-10) + (15-5) + 62*15 = 945 = 0x3b1
  assert.deepEqual(d.slice(64), [3, 11, 1]);
});
