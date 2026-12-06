import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex } from "../src/bytes.js";
import { isPhrase, newPhrase, phraseToSeed, seedToPhrase } from "../src/vault/seed.js";

test("a new phrase has 24 words and round-trips through its seed", () => {
  const p = newPhrase();
  assert.equal(p.split(" ").length, 24);
  assert.ok(isPhrase(p));
  const seed = phraseToSeed(p);
  assert.equal(seed.length, 32);
  assert.equal(seedToPhrase(seed), p);
  assert.notEqual(newPhrase(), p);
});

test("the seed is the BIP-39 entropy (official all-zero vector)", () => {
  const p = "abandon ".repeat(23) + "art";
  assert.equal(bytesToHex(phraseToSeed(p)), "0x" + "00".repeat(32));
  assert.equal(bytesToHex(phraseToSeed("  ABANDON  " + "abandon ".repeat(22) + "art ")), "0x" + "00".repeat(32));
});

test("12 words or a bad checksum are refused", () => {
  assert.ok(!isPhrase("abandon ".repeat(11) + "about"));
  assert.throws(() => phraseToSeed("abandon ".repeat(24).trim()));
});
