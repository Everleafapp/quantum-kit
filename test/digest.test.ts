import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex as hex } from "../src/bytes.js";
import { CALL_TAG, EXECUTE_TAG, RECOVER_TAG, callHash, callsHash, executeDigest, recoverDigest } from "../src/vault/digest.js";
import { vector } from "./helpers.js";

const dig = vector("reference/digest.json");
const calls = dig.calls.map((c: any) => ({ target: c.target, value: BigInt(c.value), data: c.data }));

test("tags", () => {
  assert.equal(hex(CALL_TAG), dig.tags.call);
  assert.equal(hex(EXECUTE_TAG), dig.tags.execute);
  assert.equal(hex(RECOVER_TAG), dig.tags.recover);
});

test("call hashes match the contract vectors", () => {
  assert.deepEqual(calls.map(callHash).map(hex), dig.callHashes);
  assert.equal(hex(callsHash(calls)), dig.callsHash);
  assert.equal(hex(callsHash([])), dig.emptyCallsHash);
});

test("execute and recover digests match the contract vectors", () => {
  const e = dig.exec;
  assert.equal(hex(executeDigest({ chainId: e.chainId, vault: e.vault, epoch: e.epoch, leafIndex: e.leafIndex, calls, maxRelayFee: e.maxRelayFee, deadline: e.deadline })), e.digest);
  const r = dig.recover;
  assert.equal(
    hex(recoverDigest({ chainId: r.chainId, vault: r.vault, guardianEpoch: r.guardianEpoch, leafIndex: r.leafIndex, newRoot: r.newRoot, maxRelayFee: r.maxRelayFee, deadline: r.deadline })),
    r.digest,
  );
});

test("the reference signed batch digest (chain 99901, leaf 1)", () => {
  const tree = vector("reference/tree.json");
  const d = executeDigest({ chainId: 99901, vault: dig.exec.vault, epoch: 0, leafIndex: 1, calls, maxRelayFee: 10n ** 15n, deadline: 1900000000 });
  assert.equal(hex(d), tree.signed.digest);
});

test("every field changes the digest", () => {
  const base = { chainId: 56, vault: "0x" + "11".repeat(20), epoch: 0, leafIndex: 0, calls, maxRelayFee: 0, deadline: 1 };
  const d0 = hex(executeDigest(base));
  for (const [k, v] of Object.entries({ chainId: 57, vault: "0x" + "12".repeat(20), epoch: 1, leafIndex: 1, calls: calls.slice(1), maxRelayFee: 1, deadline: 2 })) {
    assert.notEqual(hex(executeDigest({ ...base, [k]: v })), d0, k);
  }
});
