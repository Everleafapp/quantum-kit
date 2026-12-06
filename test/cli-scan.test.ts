import { test } from "node:test";
import assert from "node:assert/strict";
import { main } from "../src/cli/main.js";
import type { Io } from "../src/cli/util.js";
import { mockRpc } from "./mockrpc.js";

export function capture(env: Record<string, string> = {}, fetch?: any): Io & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return { stdout, stderr, out: (s) => stdout.push(s), err: (s) => stderr.push(s), env, fetch };
}

const A = "0x" + "ab".repeat(20);
const evm = (nonce: number, balance: bigint) =>
  mockRpc((_u, m) => (m === "eth_getTransactionCount" ? "0x" + nonce.toString(16) : m === "eth_getBalance" ? "0x" + balance.toString(16) : m === "eth_getCode" ? "0x" : "0x"));

test("help and unknown commands", async () => {
  const io = capture();
  assert.equal(await main([], io), 0);
  assert.match(io.stdout.join("\n"), /scan <address>/);
  assert.equal(await main(["nope"], io), 64);
});

test("scan prints a verdict and exits 2 when exposed", async () => {
  const io = capture({}, evm(4, 10n ** 18n));
  const code = await main(["scan", A, "--chains", "bsc,base"], io);
  assert.equal(code, 2);
  const text = io.stdout.join("\n");
  assert.match(text, /Verdict: EXPOSED/);
  assert.match(text, /BNB Chain\s+EXPOSED\s+1 BNB/);
  assert.match(text, /at risk: 1 ETH/);
});

test("scan --json, custom RPCs from flags and environment", async () => {
  const f = evm(0, 5n);
  const io = capture({ QK_RPC_BASE: "https://env.node" }, f);
  assert.equal(await main(["scan", A, "--json", "--chains", "bsc,base", "--rpc", "bsc=https://flag.node"], io), 0);
  const j = JSON.parse(io.stdout.join("\n"));
  assert.equal(j.exposure, "hidden");
  assert.equal(j.chains[0].balance, "5");
  assert.ok(f.calls.some((c) => c.startsWith("https://flag.node")));
  assert.ok(f.calls.some((c) => c.startsWith("https://env.node")));
});

test("scan usage errors", async () => {
  const io = capture();
  assert.equal(await main(["scan"], io), 64);
  assert.equal(await main(["scan", A, "--chains", "mars"], io), 64);
  assert.equal(await main(["scan", A, "--rpc", "bsc"], io), 64);
  assert.equal(await main(["scan", "hello"], capture()), 1);
});
