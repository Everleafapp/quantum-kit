import { test } from "node:test";
import assert from "node:assert/strict";
import { scanBitcoin } from "../src/exposure/bitcoin.js";
import { mockRpc } from "./mockrpc.js";

const stats = (funded: number, spent: number, spentCount: number) => ({
  funded_txo_count: 1,
  funded_txo_sum: funded,
  spent_txo_count: spentCount,
  spent_txo_sum: spent,
  tx_count: 1,
});
const esplora = (chain: ReturnType<typeof stats>, mempool = stats(0, 0, 0)) => mockRpc(() => ({ chain_stats: chain, mempool_stats: mempool }));
const opts = (f: any) => ({ fetch: f, apis: ["https://esplora.test/api"] });

test("p2pkh that never spent: hidden", async () => {
  const r = await scanBitcoin("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", opts(esplora(stats(5000, 0, 0))));
  assert.equal(r.exposure, "hidden");
  assert.equal(r.chains[0].status, "hidden");
  assert.equal(r.chains[0].balance, 5000n);
  assert.equal(r.chains[0].atRisk, 0n);
});

test("p2wpkh that spent once: what is left is at risk", async () => {
  const f = esplora(stats(10_000, 4_000, 1), stats(500, 0, 0));
  const r = await scanBitcoin("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", opts(f));
  assert.equal(r.exposure, "exposed");
  assert.equal(r.chains[0].atRisk, 6_500n);
  assert.match(f.calls[0], /\/address\/bc1q/);
});

test("p2sh that spent reveals its script", async () => {
  const r = await scanBitcoin("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", opts(esplora(stats(10, 5, 1))));
  assert.equal(r.exposure, "exposed");
  assert.match(r.chains[0].reason, /script/);
});

test("taproot is exposed as soon as it is funded", async () => {
  const r = await scanBitcoin("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0", opts(esplora(stats(42, 0, 0))));
  assert.equal(r.exposure, "exposed");
  assert.equal(r.chains[0].atRisk, 42n);
  assert.equal(r.chains[0].addressType, "p2tr");
});

test("p2pk is looked up by script hash and always exposed", async () => {
  const pk = "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f";
  const f = esplora(stats(5_000_000_000, 0, 0));
  const r = await scanBitcoin(pk, opts(f));
  assert.equal(r.exposure, "exposed");
  assert.match(f.calls[0], /\/scripthash\/[0-9a-f]{64} GET$/);
});

test("API down: hash types unknown, key types still exposed", async () => {
  const down = mockRpc(() => undefined);
  assert.equal((await scanBitcoin("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", opts(down))).exposure, "unknown");
  assert.equal((await scanBitcoin("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0", opts(down))).exposure, "exposed");
  await assert.rejects(scanBitcoin("not-an-address", opts(down)));
});
