import { test } from "node:test";
import assert from "node:assert/strict";
import { isSolanaAddress, scanSolana } from "../src/exposure/solana.js";
import { mockRpc } from "./mockrpc.js";

const ADDR = "11111111111111111111111111111111"; // the system program: 32 zero bytes

test("address check: base58 of 32 bytes", () => {
  assert.ok(isSolanaAddress(ADDR));
  assert.ok(isSolanaAddress("So11111111111111111111111111111111111111112"));
  assert.ok(!isSolanaAddress("0x" + "11".repeat(20)));
  assert.ok(!isSolanaAddress("1111"));
  assert.ok(!isSolanaAddress("0OIl" + "1".repeat(30)));
});

test("always exposed; the whole balance is at risk", async () => {
  const f = mockRpc((_u, m, p) => {
    assert.equal(m, "getBalance");
    assert.equal(p[0], ADDR);
    return { context: { slot: 1 }, value: 2_500_000_000 };
  });
  const r = await scanSolana(ADDR, { fetch: f, rpcs: ["https://sol.rpc"], tokens: false });
  assert.equal(r.exposure, "exposed");
  assert.equal(r.chains[0].balance, 2_500_000_000n);
  assert.equal(r.chains[0].atRisk, 2_500_000_000n);
});

test("unread balance is still exposed", async () => {
  const f = mockRpc(() => {
    throw new Error("down");
  });
  const r = await scanSolana(ADDR, { fetch: f, rpcs: ["https://sol.rpc"] });
  assert.equal(r.exposure, "exposed");
  assert.equal(r.chains[0].status, "unread");
  await assert.rejects(scanSolana("nope", { fetch: f }));
});
