import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex } from "../src/bytes.js";
import { parseBitcoinAddress, scriptHash } from "../src/exposure/bitcoin-address.js";

const GENESIS_PK = "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f";

test("p2pkh and p2sh (base58check)", () => {
  const a = parseBitcoinAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")!;
  assert.equal(a.type, "p2pkh");
  assert.equal(bytesToHex(a.script), "0x76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac");
  assert.equal(a.alwaysExposed, false);
  assert.equal(parseBitcoinAddress("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy")!.type, "p2sh");
  assert.equal(parseBitcoinAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb"), null, "bad checksum");
});

test("segwit v0 and taproot (BIP-173 / BIP-350 vectors)", () => {
  const w = parseBitcoinAddress("BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4")!;
  assert.equal(w.type, "p2wpkh");
  assert.equal(bytesToHex(w.script), "0x0014751e76e8199196d454941c45d1b3a323f1433bd6");
  const s = parseBitcoinAddress("bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3")!;
  assert.equal(s.type, "p2wsh");
  const t = parseBitcoinAddress("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0")!;
  assert.equal(t.type, "p2tr");
  assert.equal(t.alwaysExposed, true);
  assert.equal(bytesToHex(t.script), "0x512079be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798");
  // a v1 program in bech32 (not bech32m) is invalid
  assert.equal(parseBitcoinAddress("bc1pw508d6qejxtdg4y5r3zarvary0c5xw7kw508d6qejxtdg4y5r3zarvary0c5xw7k7grplx"), null);
  assert.equal(parseBitcoinAddress("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5"), null, "bad checksum");
});

test("a raw public key is a p2pk output", () => {
  const p = parseBitcoinAddress(GENESIS_PK)!;
  assert.equal(p.type, "p2pk");
  assert.equal(p.alwaysExposed, true);
  assert.equal(scriptHash(p.script).length, 64);
  assert.equal(parseBitcoinAddress("0x" + "11".repeat(20)), null);
  assert.equal(parseBitcoinAddress("11111111111111111111111111111111"), null);
});
