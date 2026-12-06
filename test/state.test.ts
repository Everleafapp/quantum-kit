import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex } from "../src/bytes.js";
import { selector } from "../src/vault/abi.js";
import { readVault } from "../src/vault/state.js";
import * as kit from "../src/index.js";
import { mockRpc } from "./mockrpc.js";

const V = "0x" + "ee".repeat(20);
const word = (n: bigint | number) => "0x" + BigInt(n).toString(16).padStart(64, "0");

test("a vault that is not deployed reads as fresh", async () => {
  const s = await readVault(["https://rpc.test"], V, { fetch: mockRpc(() => "0x") });
  assert.equal(s.deployed, false);
  assert.equal(s.nextLeaf, 0);
  assert.equal(s.nextReserved, 4080);
});

test("a deployed vault's getters", async () => {
  const values: Record<string, string> = {
    "root()": "0x" + "aa".repeat(32),
    "pubSeed()": "0x" + "bb".repeat(32),
    "epoch()": word(2),
    "nextLeaf()": word(17),
    "nextReserved()": word(4081),
    "guardianRoot()": word(0),
    "guardianEpoch()": word(1),
    "nextGuardianLeaf()": word(0),
    "pendingRoot()": word(0),
    "recoveryReadyAt()": word(0),
  };
  const bySel = Object.fromEntries(Object.entries(values).map(([k, v]) => [bytesToHex(selector(k)), v]));
  const f = mockRpc((_u, m, p) => (m === "eth_getCode" ? "0x363d3d37" : bySel[p[0].data]));
  const s = await readVault(["https://rpc.test"], V, { fetch: f });
  assert.equal(s.deployed, true);
  assert.equal(s.root, "0x" + "aa".repeat(32));
  assert.equal(s.epoch, 2);
  assert.equal(s.nextLeaf, 17);
  assert.equal(s.nextReserved, 4081);
  assert.equal(s.guardianRoot, null);
  assert.equal(s.guardianEpoch, 1);
  await assert.rejects(readVault(["https://rpc.test"], V, { fetch: mockRpc((_u, m) => (m === "eth_getCode" ? "0x6080" : "0x")) }), /not a Leaf Vault/);
});

test("the package entry exposes the three modules", () => {
  assert.equal(typeof kit.wots.wotsSign, "function");
  assert.equal(typeof kit.exposure.scanEvm, "function");
  assert.equal(typeof kit.vault.predictVaultAddress, "function");
  assert.equal(typeof kit.scan, "function");
});
