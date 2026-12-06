import { test } from "node:test";
import assert from "node:assert/strict";
import { getJson, jsonRpc, RpcError, type FetchLike } from "../src/exposure/rpc.js";
import { EVM_CHAINS, evmChain, formatUnits } from "../src/exposure/chains.js";

const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

test("jsonRpc falls back to the next URL", async () => {
  const seen: string[] = [];
  const f: FetchLike = async (url, init) => {
    seen.push(url);
    if (url.includes("down")) throw new Error("connect refused");
    if (url.includes("500")) return answer({}, 500);
    assert.equal(JSON.parse(init!.body!).method, "eth_chainId");
    return answer({ jsonrpc: "2.0", id: 1, result: "0x38" });
  };
  assert.equal(await jsonRpc(["https://down.example", "https://500.example", "https://ok.example"], "eth_chainId", [], { fetch: f }), "0x38");
  assert.deepEqual(seen.length, 3);
});

test("jsonRpc surfaces RPC errors and never echoes URL paths", async () => {
  const f: FetchLike = async () => answer({ jsonrpc: "2.0", id: 1, error: { message: "boom" } });
  await assert.rejects(jsonRpc(["https://node.example/v1/SECRETKEY"], "x", [], { fetch: f }), (e: RpcError) => {
    assert.match(e.message, /boom/);
    assert.doesNotMatch(e.message, /SECRETKEY/);
    return true;
  });
  await assert.rejects(jsonRpc([], "x", [], { fetch: f }), /no RPC URL/);
});

test("getJson joins base and path", async () => {
  const f: FetchLike = async (url) => answer({ url });
  assert.deepEqual(await getJson(["https://api.example/"], "/address/x", { fetch: f }), { url: "https://api.example/address/x" });
});

test("chain registry", () => {
  assert.equal(new Set(EVM_CHAINS.map((c) => c.chainId)).size, EVM_CHAINS.length);
  assert.equal(evmChain(56)?.id, "bsc");
  assert.equal(evmChain("base")?.chainId, 8453);
  assert.equal(EVM_CHAINS.filter((c) => c.leafVault).length, 12);
  for (const c of EVM_CHAINS) for (const u of c.rpcs) assert.match(u, /^https:\/\//);
});

test("formatUnits", () => {
  assert.equal(formatUnits(1500000000000000000n, 18), "1.5");
  assert.equal(formatUnits(0n, 18), "0");
  assert.equal(formatUnits(1n, 6), "0.000001");
  assert.equal(formatUnits(5000000000n, 8), "50");
});
