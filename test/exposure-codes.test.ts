import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPOSURE_EXPLANATIONS, delegationTarget, scanEvm } from "../src/exposure/evm.js";
import type { EvmChain } from "../src/exposure/chains.js";
import { mockRpc } from "./mockrpc.js";

const A = "0x" + "ab".repeat(20);
const chain = (id: string): EvmChain => ({ id, name: id.toUpperCase(), chainId: id.length, symbol: "ETH", decimals: 18, rpcs: [`https://${id}.rpc`], leafVault: false });
const TARGET = "0x" + "cd".repeat(20);

function net(state: Record<string, { nonce?: number; balance?: bigint; code?: string; down?: boolean }>) {
  return mockRpc((url, method) => {
    const s = state[new URL(url).host.split(".")[0]] ?? {};
    if (s.down) throw new Error("down");
    if (method === "eth_getTransactionCount") return "0x" + (s.nonce ?? 0).toString(16);
    if (method === "eth_getBalance") return "0x" + (s.balance ?? 0n).toString(16);
    if (method === "eth_getCode") return s.code ?? "0x";
    throw new Error("unexpected " + method);
  });
}

test("EIP-7702: a delegated account gets its own code, the target, and stays exposed", async () => {
  const f = net({ one: { code: "0xef0100" + TARGET.slice(2), balance: 7n }, two: { balance: 3n } });
  const r = await scanEvm(A, { chains: [chain("one"), chain("two")], fetch: f });
  assert.equal(r.exposure, "exposed");
  const one = r.chains.find((c) => c.chain === "one")!;
  assert.equal(one.code, "EVM_7702_DELEGATED");
  assert.equal(one.delegatedTo, TARGET);
  assert.equal(one.atRisk, 7n);
  const two = r.chains.find((c) => c.chain === "two")!;
  assert.equal(two.code, "EVM_KEY_SHOWN_ON_OTHER_CHAIN");
});

test("every EVM row carries a code with an explanation", async () => {
  const f = net({ sent: { nonce: 1, balance: 1n }, empty: {}, down: { down: true } });
  const r = await scanEvm(A, { chains: [chain("sent"), chain("empty"), chain("down")], fetch: f, timeoutMs: 200 });
  const codes = Object.fromEntries(r.chains.map((c) => [c.chain, c.code]));
  assert.deepEqual(codes, { sent: "EVM_SENT", empty: "EMPTY", down: "UNREAD" });
  for (const c of r.chains) assert.ok(EXPOSURE_EXPLANATIONS[c.code!]);
  const h = await scanEvm(A, { chains: [chain("x")], fetch: net({ x: { balance: 5n } }) });
  assert.equal(h.chains[0].code, "EVM_NEVER_SENT");
});

test("the EIP-7702 explanation says the key keeps control", () => {
  assert.match(EXPOSURE_EXPLANATIONS.EVM_7702_DELEGATED, /does not retire the key/);
  assert.equal(delegationTarget("0xef0100" + TARGET.slice(2)), TARGET);
  assert.equal(delegationTarget("0x6080"), undefined);
});
