import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDestination, checkDestinationStatic, isVaultUsableOn, vaultChains, GUARD_MESSAGES, LEAF_VAULT_SOLANA_PROGRAMS } from "../src/guard/index.js";
import { IS_VAULT_SELECTOR, LEAF_VAULT_FACTORY } from "../src/exposure/evm.js";
import { LEAF_VAULT_IMPLEMENTATION, predictVaultAddress } from "../src/vault/address.js";
import { starknetSelector } from "../src/exposure/starknet.js";
import { mockRpc } from "./mockrpc.js";

const VAULT = "0x" + "ab".repeat(20);
const SOL = "11111111111111111111111111111112";
const SN = "0x0" + "1".repeat(63);
const CODE = "0x6080604052";

type Evm = { factory?: boolean; impl?: boolean; dest?: string; nonce?: number; isVault?: boolean; down?: boolean };
function evmNet(s: Evm) {
  return mockRpc((_url, method, params) => {
    if (s.down) throw new Error("down");
    if (method === "eth_getCode") {
      const a = String(params[0]).toLowerCase();
      if (a === LEAF_VAULT_FACTORY.toLowerCase()) return s.factory === false ? "0x" : CODE;
      if (a === LEAF_VAULT_IMPLEMENTATION.toLowerCase()) return s.impl === false ? "0x" : CODE;
      return s.dest ?? "0x";
    }
    if (method === "eth_getTransactionCount") return "0x" + (s.nonce ?? 0).toString(16);
    if (method === "eth_call") {
      assert.ok(params[0].data.startsWith(IS_VAULT_SELECTOR));
      return "0x" + (s.isVault ? "1" : "0").padStart(64, "0");
    }
    throw new Error("unexpected " + method);
  });
}

test("static: a Leaf Vault on Ethereum mainnet is refused (no factory)", () => {
  const r = checkDestinationStatic({ family: "evm", chain: "ethereum", address: VAULT });
  assert.equal(r.code, "NO_VAULT_FACTORY");
  assert.equal(r.level, "refuse");
  assert.equal(r.allowed, false);
  assert.match(r.message, /Ethereum/);
  assert.match(r.message, /belongs to nobody/);
});

test("static: numeric chain ids work (1 = Ethereum refused, 56 = BNB allowed)", () => {
  assert.equal(checkDestinationStatic({ family: "evm", chain: 1, address: VAULT }).code, "NO_VAULT_FACTORY");
  const bsc = checkDestinationStatic({ family: "evm", chain: 56, address: VAULT });
  assert.equal(bsc.code, "VAULT_CHAIN_OPEN");
  assert.equal(bsc.chain, "bsc");
  assert.equal(bsc.allowed, true);
});

test("static: every factory chain is open and every other chain is refused", () => {
  const { evm } = vaultChains();
  assert.ok(evm.includes("bsc") && evm.includes("base") && !evm.includes("ethereum"));
  for (const c of evm) assert.equal(checkDestinationStatic({ family: "evm", chain: c, address: VAULT }).code, "VAULT_CHAIN_OPEN", c);
});

test("static: unknown chain and bad address", () => {
  assert.equal(checkDestinationStatic({ family: "evm", chain: "nochain", address: VAULT }).code, "UNKNOWN_CHAIN");
  assert.equal(checkDestinationStatic({ family: "evm", chain: "bsc", address: "0x1234" }).code, "BAD_ADDRESS");
  assert.equal(checkDestinationStatic({ family: "solana", chain: "solana", address: VAULT }).code, "BAD_ADDRESS");
  assert.equal(checkDestinationStatic({ family: "starknet", chain: "starknet", address: SOL }).code, "BAD_ADDRESS");
  assert.equal(checkDestinationStatic({ family: "solana", chain: "solana-mars", address: SOL }).code, "UNKNOWN_CHAIN");
});

test("static: a Solana Leaf Vault is refused on every cluster (program not deployed)", () => {
  assert.deepEqual(vaultChains().solana, []);
  for (const chain of ["solana", "mainnet-beta", "devnet", "testnet", "solana-localnet"]) {
    const r = checkDestinationStatic({ family: "solana", chain, address: SOL });
    assert.equal(r.code, "NO_VAULT_PROGRAM", chain);
    assert.equal(r.allowed, false);
  }
  assert.ok(Object.values(LEAF_VAULT_SOLANA_PROGRAMS).every((p) => p === null));
});

test("static: a plain address is allowed with a warning; a wrong kind is refused", () => {
  const r = checkDestinationStatic({ family: "evm", chain: "ethereum", address: VAULT, kind: "address" });
  assert.equal(r.code, "PLAIN_ADDRESS");
  assert.equal(r.level, "warn");
  assert.equal(r.allowed, true);
  assert.equal(checkDestinationStatic({ family: "solana", chain: "solana", address: SOL, kind: "address" }).code, "PLAIN_ADDRESS");
  assert.equal(checkDestinationStatic({ family: "evm", chain: "bsc", address: VAULT, kind: "leaf-account" }).code, "WRONG_KIND");
  assert.equal(checkDestinationStatic({ family: "starknet", chain: "starknet", address: SN, kind: "leaf-vault" }).code, "WRONG_KIND");
});

test("every code has a message", () => {
  for (const [k, v] of Object.entries(GUARD_MESSAGES)) assert.ok(v.length > 10, k);
});

test("live: Ethereum refuses without touching the network", async () => {
  const f = evmNet({});
  const r = await checkDestination({ family: "evm", chain: "ethereum", address: VAULT }, { fetch: f });
  assert.equal(r.code, "NO_VAULT_FACTORY");
  assert.equal(f.calls.length, 0);
});

test("live: isVaultUsableOn reads the factory and implementation code", async () => {
  assert.equal((await isVaultUsableOn("bsc", { fetch: evmNet({}) })).code, "VAULT_CHAIN_OPEN");
  assert.equal((await isVaultUsableOn("bsc", { fetch: evmNet({ factory: false }) })).code, "FACTORY_NOT_DEPLOYED");
  assert.equal((await isVaultUsableOn("bsc", { fetch: evmNet({ impl: false }) })).code, "FACTORY_NOT_DEPLOYED");
  assert.equal((await isVaultUsableOn("bsc", { fetch: evmNet({ down: true }) })).code, "CHAIN_UNREAD");
  assert.equal((await isVaultUsableOn(1, { fetch: evmNet({}) })).code, "NO_VAULT_FACTORY");
  assert.equal((await isVaultUsableOn("nochain")).code, "UNKNOWN_CHAIN");
});

test("live: a deployed vault passes, another contract is refused", async () => {
  assert.equal((await checkDestination({ family: "evm", chain: "base", address: VAULT }, { fetch: evmNet({ dest: CODE, isVault: true }) })).code, "DEPLOYED_VAULT");
  const r = await checkDestination({ family: "evm", chain: "base", address: VAULT }, { fetch: evmNet({ dest: CODE, isVault: false }) });
  assert.equal(r.code, "NOT_A_LEAF_VAULT");
  assert.equal(r.allowed, false);
});

test("live: an address that has sent, or carries an EIP-7702 delegation, is refused", async () => {
  assert.equal((await checkDestination({ family: "evm", chain: "bsc", address: VAULT }, { fetch: evmNet({ nonce: 2 }) })).code, "DESTINATION_HAS_SENT");
  const delegated = "0xef0100" + "cd".repeat(20);
  assert.equal((await checkDestination({ family: "evm", chain: "bsc", address: VAULT }, { fetch: evmNet({ dest: delegated }) })).code, "DESTINATION_HAS_SENT");
});

test("live: an empty address is a warning unless the first root and salt prove it", async () => {
  const root = "0x" + "11".repeat(32);
  const salt = "0x" + "22".repeat(32);
  const predicted = predictVaultAddress(root, salt);
  const w = await checkDestination({ family: "evm", chain: "bsc", address: predicted }, { fetch: evmNet({}) });
  assert.equal(w.code, "UNVERIFIED_VAULT_ADDRESS");
  assert.equal(w.level, "warn");
  const ok = await checkDestination({ family: "evm", chain: "bsc", address: predicted, firstRoot: root, salt }, { fetch: evmNet({}) });
  assert.equal(ok.code, "PREDICTED_VAULT");
  const bad = await checkDestination({ family: "evm", chain: "bsc", address: VAULT, firstRoot: root, salt }, { fetch: evmNet({}) });
  assert.equal(bad.code, "PREDICTION_MISMATCH");
});

test("live: a factory chain whose factory has no code is refused", async () => {
  const r = await checkDestination({ family: "evm", chain: "arbitrum", address: VAULT }, { fetch: evmNet({ factory: false }) });
  assert.equal(r.code, "FACTORY_NOT_DEPLOYED");
});

test("live: a chain that does not answer is refused, never assumed fine", async () => {
  const r = await checkDestination({ family: "evm", chain: "bsc", address: VAULT }, { fetch: evmNet({ down: true }), timeoutMs: 200 });
  assert.equal(r.code, "CHAIN_UNREAD");
  assert.equal(r.allowed, false);
});

test("live: Solana with a test program map checks the program is executable", async () => {
  const programs = { "solana-localnet": SOL };
  const exec = mockRpc((_u, m) => (m === "getAccountInfo" ? { value: { executable: true } } : null));
  const r = await checkDestination({ family: "solana", chain: "solana-localnet", address: SOL }, { fetch: exec, solanaPrograms: programs });
  assert.equal(r.code, "UNVERIFIED_VAULT_ADDRESS");
  const missing = mockRpc(() => ({ value: null }));
  assert.equal((await checkDestination({ family: "solana", chain: "solana-localnet", address: SOL }, { fetch: missing, solanaPrograms: programs })).code, "NO_VAULT_PROGRAM");
  const mainnet = await checkDestination({ family: "solana", chain: "solana", address: SOL }, { fetch: exec });
  assert.equal(mainnet.code, "NO_VAULT_PROGRAM");
});

function snNet(o: { deployed: boolean; leaf: boolean }) {
  const info = starknetSelector("signer_info");
  return (async (_url: string, init?: { body?: string }) => {
    const { method, params } = JSON.parse(init!.body!);
    let body: unknown;
    if (method === "starknet_getClassHashAt") body = o.deployed ? { result: "0x1234" } : { error: { code: 20, message: "Contract not found" } };
    else if (method === "starknet_call") {
      const sel = params[0].entry_point_selector;
      body = sel === info && o.leaf ? { result: ["0x99", "0x0", "0xa", "0x1", "0x3", "0x0"] } : { error: { code: 40, message: "Entry point not found" } };
    } else body = { error: { message: "unexpected" } };
    return { ok: true, status: 200, json: async () => body };
  }) as any;
}

test("live: Starknet leaf account passes, classical account refused, undeployed warns", async () => {
  assert.equal((await checkDestination({ family: "starknet", chain: "starknet", address: SN }, { fetch: snNet({ deployed: true, leaf: true }) })).code, "LEAF_ACCOUNT");
  assert.equal((await checkDestination({ family: "starknet", chain: "starknet", address: SN }, { fetch: snNet({ deployed: true, leaf: false }) })).code, "NOT_A_LEAF_ACCOUNT");
  const u = await checkDestination({ family: "starknet", chain: "starknet", address: SN }, { fetch: snNet({ deployed: false, leaf: false }) });
  assert.equal(u.code, "UNDEPLOYED_ACCOUNT");
  assert.equal(u.allowed, true);
});
