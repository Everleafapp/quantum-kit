import { test } from "node:test";
import assert from "node:assert/strict";
import * as V from "../src/vault/index.js";
import { cachedLeaves, vector } from "./helpers.js";

const kit = vector("kit/wots.json");
const v = vector("kit/vault.json");

test("vault vectors: address and first spend reproduce", async () => {
  const main = V.growTree(kit.seed, { leaves: cachedLeaves(0, 0) });
  assert.equal(main.root, v.firstRoot);
  assert.equal(V.predictVaultAddress(v.firstRoot, v.salt), v.vault);
  const c = v.chains[0];
  const s = await V.signExecute(main, { chainId: c.chainId, vault: v.vault, calls: [V.sendNative(v.to, 10n ** 16n)], maxRelayFee: 0n, deadline: v.deadline, leafIndex: 0 }, new V.MemoryLedger());
  assert.equal(s.digest, c.deployDigest);
  assert.equal(V.encodeDeployAndExecute({ ...s, firstRoot: main.root, salt: v.salt }), c.deployAndExecute);
});
