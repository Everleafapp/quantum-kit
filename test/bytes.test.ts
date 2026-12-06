import { test } from "node:test";
import assert from "node:assert/strict";
import { addressWord, bytes32, bytesToBigInt, bytesToHex, concat, equalBytes, hexToBytes, u256 } from "../src/bytes.js";

test("hex round trip", () => {
  assert.equal(bytesToHex(hexToBytes("0x00ff10Ab")), "0x00ff10ab");
  assert.deepEqual(hexToBytes("0102"), new Uint8Array([1, 2]));
  assert.throws(() => hexToBytes("0x123"), /odd/);
  assert.throws(() => hexToBytes("0xzz"), /hex/);
});

test("u256 is a big-endian 32-byte word", () => {
  assert.equal(bytesToHex(u256(1)), "0x" + "00".repeat(31) + "01");
  assert.equal(bytesToBigInt(u256(2n ** 255n + 7n)), 2n ** 255n + 7n);
  assert.throws(() => u256(-1));
  assert.throws(() => u256(1n << 256n));
});

test("addresses pad to a word; bytes32 checks length", () => {
  const w = addressWord("0x" + "11".repeat(20));
  assert.equal(w.length, 32);
  assert.equal(bytesToHex(w.subarray(0, 12)), "0x" + "00".repeat(12));
  assert.throws(() => addressWord("0x1234"));
  assert.throws(() => bytes32("0x12"));
  assert.equal(bytes32("0x" + "ab".repeat(32)).length, 32);
});

test("concat and equalBytes", () => {
  const c = concat(new Uint8Array([1]), new Uint8Array([2, 3]));
  assert.ok(equalBytes(c, new Uint8Array([1, 2, 3])));
  assert.ok(!equalBytes(c, new Uint8Array([1, 2, 4])));
  assert.ok(!equalBytes(c, new Uint8Array([1, 2])));
});
