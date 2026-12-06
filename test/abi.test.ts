import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex, hexToBytes, u256 } from "../src/bytes.js";
import { keccak256 } from "../src/wots/hash.js";
import * as A from "../src/vault/abi.js";
import * as act from "../src/vault/actions.js";

const sig = Array.from({ length: 67 }, (_, i) => bytesToHex(keccak256(u256(i))));
const path = Array.from({ length: 12 }, (_, i) => bytesToHex(keccak256(u256(100 + i))));
const calls = [
  { target: "0x2222222222222222222222222222222222222222", value: 10n ** 18n, data: "0x" },
  { target: "0x3333333333333333333333333333333333333333", value: 0n, data: A.encodeErc20Transfer("0x4444444444444444444444444444444444444444", 7n) },
  { target: "0x5555555555555555555555555555555555555555", value: 5n, data: "0x" + "ab".repeat(37) },
];
const h = (x: string) => bytesToHex(keccak256(hexToBytes(x)));

// Expected hashes: the same arguments encoded by Foundry's `cast calldata` (2026-12-06).
test("execute, deployAndExecute and proposeRecovery calldata equal cast's encoding", () => {
  assert.equal(h(A.encodeExecute({ sig, leafIndex: 9, authPath: path, calls, maxRelayFee: 10n ** 15n, deadline: 1900000000 })), "0xb436d3945c4c93d18bef91544e8b45d67321d878fa4e41afbb6bb2520b68116c");
  assert.equal(
    h(A.encodeDeployAndExecute({ firstRoot: sig[0], salt: sig[1], sig, leafIndex: 9, authPath: path, calls, maxRelayFee: 10n ** 15n, deadline: 1900000000 })),
    "0xd27d83d9845d3f041cc673b96bce2c67753cd1e5b55b9e141a7820ae1d46fa70",
  );
  assert.equal(h(A.encodeProposeRecovery({ sig, leafIndex: 3, authPath: path, newRoot: sig[2], maxRelayFee: 0, deadline: 5 })), "0x97b06d9adcb441aaaedb49451f7bda1bd5512cd2457ace2dfd6bd6d0938dfc28");
});

test("selectors", () => {
  assert.equal(bytesToHex(A.selector("transfer(address,uint256)")), "0xa9059cbb");
  assert.equal(A.encodeErc20Transfer("0x4444444444444444444444444444444444444444", 7n), "0xa9059cbb0000000000000000000000004444444444444444444444444444444444444444" + "0".repeat(63) + "7");
  assert.equal(A.encodeSetRoot("0x" + "11".repeat(32)).length, 2 + 8 + 64);
  assert.throws(() => A.encodeExecute({ sig: sig.slice(1), leafIndex: 0, authPath: path, calls: [], maxRelayFee: 0, deadline: 0 }));
});

test("actions build the right calls", () => {
  const vault = "0x" + "99".repeat(20);
  assert.deepEqual(act.sendNative("0x" + "22".repeat(20), 5n), { target: "0x" + "22".repeat(20), value: 5n, data: "0x" });
  assert.equal((act.sendToken("0x" + "33".repeat(20), "0x" + "44".repeat(20), 1n).data as string).slice(0, 10), "0xa9059cbb");
  assert.throws(() => act.sendNative("0x1234", 1n));
  assert.throws(() => act.sendNative("0x" + "22".repeat(20), -1n));
  const ok = [act.regrow(vault, "0x" + "aa".repeat(32)), act.setGuardian(vault, "0x" + "00".repeat(32)), act.cancelRecovery(vault)];
  assert.ok(act.reservedLeafMaySign(vault, ok));
  assert.ok(!act.reservedLeafMaySign(vault, [act.sendNative(vault, 1n)]));
  assert.ok(!act.reservedLeafMaySign(vault, [act.regrow("0x" + "98".repeat(20), "0x" + "aa".repeat(32))]));
  assert.throws(() => act.checkLeafForCalls(vault, 4080, [act.sendNative("0x" + "22".repeat(20), 1n)]));
  act.checkLeafForCalls(vault, 4079, [act.sendNative("0x" + "22".repeat(20), 1n)]);
  act.checkLeafForCalls(vault, 4095, ok);
});
