import { test } from "node:test";
import assert from "node:assert/strict";
import { detectFamily, reportToJson, scan } from "../src/exposure/index.js";
import { mockRpc } from "./mockrpc.js";

test("detectFamily", () => {
  assert.equal(detectFamily("0x" + "ab".repeat(20)), "evm");
  assert.equal(detectFamily("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"), "bitcoin");
  assert.equal(detectFamily("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"), "bitcoin");
  assert.equal(detectFamily("So11111111111111111111111111111111111111112"), "solana");
  assert.equal(detectFamily("hello"), null);
});

test("scan routes by family and reports JSON-safe values", async () => {
  const f = mockRpc((url, method) => {
    if (method === "getBalance") return { value: 7 };
    return undefined;
  });
  const r = await scan(" So11111111111111111111111111111111111111112 ", { fetch: f, solanaRpcs: ["https://sol.test"] });
  assert.equal(r.family, "solana");
  const j = reportToJson(r) as any;
  assert.equal(j.chains[0].balance, "7");
  await assert.rejects(scan("nope"), /Not an EVM/);
});
