import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex, utf8 } from "../src/bytes.js";
import { keccak256 } from "../src/wots/hash.js";
import { IS_VAULT_SELECTOR, LEAF_VAULT_FACTORY, scanEvm } from "../src/exposure/evm.js";
import type { EvmChain } from "../src/exposure/chains.js";
import { mockRpc } from "./mockrpc.js";

const A = "0x" + "ab".repeat(20);
const chain = (id: string, leafVault = true): EvmChain => ({ id, name: id.toUpperCase(), chainId: id.length, symbol: "ETH", decimals: 18, rpcs: [`https://${id}.rpc`], leafVault });
const chains = [chain("one"), chain("two"), chain("three")];

type State = { nonce?: number; balance?: bigint; code?: string; vault?: boolean; down?: boolean };
function net(state: Record<string, State>) {
  return mockRpc((url, method, params) => {
    const s = state[new URL(url).host.split(".")[0]] ?? {};
    if (s.down) throw new Error("down");
    if (method === "eth_getTransactionCount") return "0x" + (s.nonce ?? 0).toString(16);
    if (method === "eth_getBalance") return "0x" + (s.balance ?? 0n).toString(16);
    if (method === "eth_getCode") return s.code ?? "0x";
    if (method === "eth_call") {
      assert.equal(params[0].to, LEAF_VAULT_FACTORY);
      assert.ok(params[0].data.startsWith(IS_VAULT_SELECTOR));
      return "0x" + (s.vault ? "1" : "0").padStart(64, "0");
    }
    throw new Error("unexpected " + method);
  });
}

test("isVault selector", () => {
  assert.equal(bytesToHex(keccak256(utf8("isVault(address)"))).slice(0, 10), IS_VAULT_SELECTOR);
});

test("a send on one chain exposes the balances on every chain", async () => {
  const f = net({ one: { nonce: 3, balance: 0n }, two: { balance: 5n }, three: {} });
  const r = await scanEvm(A, { chains, fetch: f });
  assert.equal(r.exposure, "exposed");
  assert.deepEqual(r.exposedOn, ["one"]);
  const by = Object.fromEntries(r.chains.map((c) => [c.chain, c]));
  assert.equal(by.one.status, "exposed");
  assert.equal(by.one.nonce, 3);
  assert.equal(by.two.status, "exposed");
  assert.equal(by.two.atRisk, 5n);
  assert.equal(by.three.status, "empty");
});

test("never sent: hidden", async () => {
  const r = await scanEvm(A, { chains, fetch: net({ one: { balance: 10n } }) });
  assert.equal(r.exposure, "hidden");
  assert.equal(r.chains[0].status, "hidden");
  assert.equal(r.chains[0].atRisk, 0n);
});

test("an EIP-7702 delegation exposes the key even at nonce 0", async () => {
  const r = await scanEvm(A, { chains, fetch: net({ two: { balance: 1n, code: "0xef0100" + "11".repeat(20) } }) });
  assert.equal(r.exposure, "exposed");
  assert.deepEqual(r.exposedOn, ["two"]);
  assert.match(r.chains[1].reason, /7702/);
});

test("contracts and Leaf Vaults", async () => {
  const c = await scanEvm(A, { chains, fetch: net({ one: { nonce: 1, code: "0x6080" } }) });
  assert.equal(c.exposure, "contract");
  const v = await scanEvm(A, { chains, fetch: net({ one: { nonce: 1, code: "0x363d3d37", vault: true, balance: 9n } }) });
  assert.equal(v.exposure, "vault");
  assert.equal(v.chains[0].status, "vault");
  assert.equal(v.chains[0].atRisk, 0n);
});

test("a chain that does not answer is unread; custom RPCs replace the defaults", async () => {
  const f = net({ two: { down: true }, one: { nonce: 1 } });
  const r = await scanEvm(A, { chains, fetch: f });
  assert.equal(r.chains[1].status, "unread");
  assert.equal(r.chains[1].balance, null);
  const g = net({ mine: { nonce: 2 } });
  const r2 = await scanEvm(A, { chains: [chains[0]], rpcs: { one: ["https://mine.node"] }, fetch: g });
  assert.equal(r2.chains[0].nonce, 2);
  assert.ok(g.calls.every((c) => c.startsWith("https://mine.node")));
  await assert.rejects(scanEvm("0x1234", { chains, fetch: g }));
});
