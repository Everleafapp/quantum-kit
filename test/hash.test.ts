import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex, bytesToBigInt, concat, hexToBytes, utf8 } from "../src/bytes.js";
import { adrs, keccak256, tweakHash } from "../src/wots/hash.js";

// Known answers: keccak256("") and keccak256("abc") (Ethereum's keccak, not SHA3).
test("keccak256 known answers", () => {
  assert.equal(bytesToHex(keccak256(new Uint8Array())), "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(bytesToHex(keccak256(utf8("abc"))), "0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45");
});

test("adrs packs the fields at the verifier's bit offsets", () => {
  const w = bytesToBigInt(adrs(2, 1, 0x01020304, 0x0a0b0c0d, 0x0e0f, 0x1011));
  const want = (2n << 248n) | (1n << 240n) | (0x01020304n << 208n) | (0x0a0b0c0dn << 176n) | (0x0e0fn << 160n) | (0x1011n << 144n);
  assert.equal(w, want);
  assert.equal(adrs(0, 0, 0).length, 32);
  assert.throws(() => adrs(0, 0, 2 ** 32));
  assert.throws(() => adrs(0, 0, 0, 0, 1 << 16));
  assert.throws(() => adrs(0, 0, 0.5));
});

test("tweakHash is keccak256 of pubSeed || adrs || data", () => {
  const ps = hexToBytes("0x" + "aa".repeat(32));
  const a = adrs(0, 0, 0, 1, 2, 3);
  const x = hexToBytes("0x" + "bb".repeat(32));
  assert.deepEqual(tweakHash(ps, a, x), keccak256(concat(ps, a, x)));
});
