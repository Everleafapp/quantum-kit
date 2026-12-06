import { test } from "node:test";
import assert from "node:assert/strict";
import { create2Address, predictVaultAddress, toChecksumAddress, LEAF_VAULT_CHAINS } from "../src/vault/address.js";
import { vector } from "./helpers.js";

test("EIP-55 checksums (EIP-55 test addresses)", () => {
  for (const a of ["0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed", "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359", "0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB"]) {
    assert.equal(toChecksumAddress(a.toLowerCase()), a);
  }
});

test("CREATE2 (EIP-1014 example 1)", () => {
  assert.equal(create2Address("0x0000000000000000000000000000000000000000", "0x" + "00".repeat(32), "0xbc36789e7a1e281436464229828f817d6612f7b477d66591ff96a9e064bcc98a"), "0x4D1A2e2bB4F88F0250f26Ffff098B0b30B26BF38");
});

// Checked on 2026-12-06 with eth_call LeafVaultFactory.predict(root, salt) on BNB Chain, Base and Elysium: all three
// returned 0x3772ed79e0868bf46474ffbf345ef9d29d2ef3d5 for the reference tree's root and public seed.
test("the reference vault address equals the deployed factory's predict()", () => {
  const tree = vector("reference/tree.json");
  assert.equal(predictVaultAddress(tree.root, tree.pubSeed), "0x3772ed79E0868Bf46474ffbf345Ef9D29d2ef3D5");
  assert.notEqual(predictVaultAddress(tree.root, tree.root), predictVaultAddress(tree.root, tree.pubSeed));
  assert.equal(Object.keys(LEAF_VAULT_CHAINS).length, 12);
});
