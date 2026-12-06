import { test } from "node:test";
import assert from "node:assert/strict";
import { toRelayRequest, submitRelay, RELAY_CHAINS, type RelayRequest } from "../src/vault/relay.js";
import { LEAF_VAULT_CHAINS } from "../src/vault/address.js";
import type { SignedExecute } from "../src/vault/signer.js";

const w = (b: string) => ("0x" + b.repeat(32)) as `0x${string}`;
const signed: SignedExecute = {
  chainId: 56,
  vault: ("0x" + "ee".repeat(20)) as `0x${string}`,
  epoch: 0,
  leafIndex: 3,
  digest: w("dd"),
  sig: Array.from({ length: 67 }, () => w("ab")),
  authPath: Array.from({ length: 12 }, () => w("cd")),
  calls: [{ target: "0x" + "22".repeat(20), value: 10n ** 18n }],
  maxRelayFee: 10n ** 15n,
  deadline: 2_000_000_000,
};

test("relay request shape", () => {
  const r = toRelayRequest(signed);
  assert.equal(r.sig.length, 2 + 67 * 64);
  assert.deepEqual(r.calls, [{ to: "0x" + "22".repeat(20), value: "1000000000000000000", data: "0x" }]);
  assert.equal(r.maxRelayFee, "1000000000000000");
  assert.equal(r.deployRoot, undefined);
  const d = toRelayRequest(signed, { firstRoot: w("01"), salt: w("02") });
  assert.equal(d.deployRoot, w("01"));
  assert.equal(d.salt, w("02"));
  assert.throws(() => toRelayRequest({ ...signed, calls: [] }));
});

test("relay chains are the factory chains", () => {
  assert.deepEqual(Object.keys(RELAY_CHAINS).sort(), Object.keys(LEAF_VAULT_CHAINS).sort());
});

test("submitRelay posts to /api/relay/:chain and returns the tx hash", async () => {
  let seen: { url: string; body: RelayRequest } | null = null;
  const fetch = async (url: string, init?: { body?: string }) => {
    seen = { url, body: JSON.parse(init!.body!) };
    return { ok: true, status: 200, json: async () => ({ txHash: w("99") }) };
  };
  const a = await submitRelay(56, toRelayRequest(signed), { baseUrl: "https://relay.example/", fetch });
  assert.equal(a.txHash, w("99"));
  assert.equal(seen!.url, "https://relay.example/api/relay/bsc");
  assert.equal(seen!.body.leafIndex, 3);
});

test("submitRelay errors", async () => {
  const refuse = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: "fee too low" } }) });
  await assert.rejects(submitRelay(56, toRelayRequest(signed), { fetch: refuse }), /fee too low/);
  await assert.rejects(submitRelay(1, toRelayRequest(signed), { fetch: refuse }), /no Leaf Vault relay/);
  await assert.rejects(submitRelay(56, toRelayRequest(signed), { baseUrl: "http://evil.example", fetch: refuse }), /https/);
});
