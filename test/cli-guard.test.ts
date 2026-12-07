import { test } from "node:test";
import assert from "node:assert/strict";
import { main } from "../src/cli/main.js";

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { out: (s: string) => void out.push(s), err: (s: string) => void err.push(s), env: {}, fetch: (async () => { throw new Error("no network in tests"); }) as any } };
}

test("check-destination refuses a vault on Ethereum, offline, exit 3", async () => {
  const t = io();
  const code = await main(["check-destination", "0x" + "ab".repeat(20), "--chain", "ethereum", "--offline"], t.io);
  assert.equal(code, 3);
  assert.match(t.out.join("\n"), /REFUSE NO_VAULT_FACTORY/);
});

test("check-destination refuses a Solana vault on mainnet", async () => {
  const t = io();
  const code = await main(["check-destination", "11111111111111111111111111111112", "--chain", "solana", "--json"], t.io);
  assert.equal(code, 3);
  assert.equal(JSON.parse(t.out.join("")).code, "NO_VAULT_PROGRAM");
});

test("check-destination allows a factory chain offline, refuses it live when the chain is down", async () => {
  const t = io();
  assert.equal(await main(["check-destination", "0x" + "ab".repeat(20), "--chain", "56", "--offline"], t.io), 0);
  const u = io();
  assert.equal(await main(["check-destination", "0x" + "ab".repeat(20), "--chain", "bsc", "--timeout", "100"], u.io), 3);
  assert.match(u.out.join("\n"), /CHAIN_UNREAD/);
});

test("check-destination needs --chain", async () => {
  const t = io();
  assert.equal(await main(["check-destination", "0x" + "ab".repeat(20)], t.io), 64);
});
