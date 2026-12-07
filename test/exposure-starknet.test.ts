import { test } from "node:test";
import assert from "node:assert/strict";
import { detectFamily, scan } from "../src/exposure/index.js";
import { isStarknetAddress, scanStarknet, starknetAddress, starknetSelector } from "../src/exposure/starknet.js";
import type { FetchLike } from "../src/exposure/rpc.js";

const ACC = "0x0" + "1a".repeat(31) + "b"; // 64 hex digits
const STRK = "0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d";
const SEL = Object.fromEntries(
  ["signer_info", "get_public_key", "getPublicKey", "get_signers", "get_owner", "get_owner_guid", "balance_of"].map((n) => [starknetSelector(n), n]),
);

/** A fake Starknet node: `account` maps getter names to their result; anything else is an "entry point not found". */
function node(o: { deployed: boolean; nonce?: number; account?: Record<string, string[]>; strk?: bigint; eth?: bigint; down?: boolean }): FetchLike & { methods: string[] } {
  const methods: string[] = [];
  const f = (async (_url: string, init?: { body?: string }) => {
    if (o.down) throw new Error("connection refused");
    const { method, params } = JSON.parse(init!.body!);
    methods.push(method);
    const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, ...(body as object) }) });
    if (method === "starknet_getClassHashAt") return reply(o.deployed ? { result: "0x123" } : { error: { code: 20, message: "Contract not found" } });
    if (method === "starknet_getNonce") return reply({ result: "0x" + (o.nonce ?? 0).toString(16) });
    if (method === "starknet_call") {
      const name = SEL[params[0].entry_point_selector];
      if (name === "balance_of") {
        const v = params[0].contract_address === STRK ? (o.strk ?? 0n) : (o.eth ?? 0n);
        return reply({ result: ["0x" + (v & ((1n << 128n) - 1n)).toString(16), "0x" + (v >> 128n).toString(16)] });
      }
      const r = o.account?.[name];
      return reply(r ? { result: r } : { error: { code: 40, message: "Contract error: entry point not found" } });
    }
    return reply({ error: { code: -32601, message: "method not found" } });
  }) as FetchLike & { methods: string[] };
  f.methods = methods;
  return f;
}

const opts = (f: FetchLike) => ({ fetch: f, rpcs: ["https://sn.rpc"] });

test("Starknet addresses: 41 to 64 hex digits, below the field prime; 40 digits stay EVM", () => {
  assert.ok(isStarknetAddress(ACC));
  assert.ok(isStarknetAddress(STRK));
  assert.ok(!isStarknetAddress("0x" + "11".repeat(20)));
  assert.ok(!isStarknetAddress("0x" + "f".repeat(64)));
  assert.equal(detectFamily(STRK), "starknet");
  assert.equal(detectFamily("0x" + "11".repeat(20)), "evm");
  assert.equal(starknetAddress("0x" + "1".repeat(41)).length, 66);
});

test("selectors are starknet_keccak", () => {
  assert.equal(starknetSelector("transfer"), "0x83afd3f4caedc6eebf44246fe54e38c95e3179a5ec9ea81740eca5b482d12e");
  assert.equal(starknetSelector("balance_of"), "0x35a73cd311a05d46deda634c5ee045db92f811b4e74bca4437fcb5302b7af33");
});

test("a deployed STARK-curve account is exposed, its balances at risk", async () => {
  const f = node({ deployed: true, nonce: 12, account: { get_public_key: ["0xabc"] }, strk: 5n * 10n ** 18n, eth: 2n ** 130n });
  const r = await scanStarknet(ACC, opts(f));
  assert.equal(r.family, "starknet");
  assert.equal(r.exposure, "exposed");
  assert.deepEqual(r.exposedOn, ["starknet"]);
  assert.match(r.reason, /get_public_key.*12 transactions/);
  assert.equal(r.chains[0].symbol, "STRK");
  assert.equal(r.chains[0].atRisk, 5n * 10n ** 18n);
  assert.equal(r.chains[1].balance, 2n ** 130n);
  assert.equal(r.chains[0].nonce, 12);
});

test("other classical getters: getPublicKey, get_signers, a STARK-key owner", async () => {
  const cases: Record<string, string[]>[] = [{ getPublicKey: ["0x5"] }, { get_signers: ["0x1", "0x77", "0x0"] }, { get_owner: ["0x" + "ab".repeat(30)] }];
  for (const account of cases) {
    const r = await scanStarknet(ACC, opts(node({ deployed: true, nonce: 0, account })));
    assert.equal(r.exposure, "exposed", JSON.stringify(account));
  }
});

test("an Ethereum-address owner is exposed only after it signed", async () => {
  const owner = { get_owner: ["0x" + "12".repeat(20)] };
  assert.equal((await scanStarknet(ACC, opts(node({ deployed: true, nonce: 0, account: owner })))).exposure, "hidden");
  assert.equal((await scanStarknet(ACC, opts(node({ deployed: true, nonce: 3, account: owner })))).exposure, "exposed");
  const guid = { get_owner_guid: ["0x99"] };
  assert.equal((await scanStarknet(ACC, opts(node({ deployed: true, nonce: 0, account: guid })))).exposure, "hidden");
  assert.equal((await scanStarknet(ACC, opts(node({ deployed: true, nonce: 1, account: guid })))).exposure, "exposed");
});

test("a leaf account counts as hash-based", async () => {
  const info = ["0x" + "5".repeat(60), "0x1234", "0xa", "0x1", "0x7", "0x3c0"];
  const r = await scanStarknet(ACC, opts(node({ deployed: true, nonce: 7, account: { signer_info: info, get_public_key: ["0x1"] }, strk: 10n })));
  assert.equal(r.exposure, "vault");
  assert.match(r.reason, /leaf account.*epoch 1, 7 transaction leaves/);
  assert.equal(r.chains[0].atRisk, 0n);
});

test("not deployed: hidden with funds, hidden and empty without", async () => {
  const f = node({ deployed: false, strk: 3n });
  const r = await scanStarknet(ACC, opts(f));
  assert.equal(r.exposure, "hidden");
  assert.equal(r.chains[0].status, "hidden");
  assert.ok(!f.methods.includes("starknet_getNonce"));
  const e = await scanStarknet(ACC, opts(node({ deployed: false })));
  assert.equal(e.chains[0].status, "empty");
});

test("a contract without known getters, and a node that is down", async () => {
  const r = await scanStarknet(ACC, opts(node({ deployed: true, nonce: 0 })));
  assert.equal(r.exposure, "contract");
  const d = await scan(ACC, { fetch: node({ deployed: true, down: true }), starknetRpcs: ["https://sn.rpc"] });
  assert.equal(d.exposure, "unknown");
  assert.equal(d.chains[0].status, "unread");
});

test("a class in safeClassHashes counts as hash-based without asking for a signer", async () => {
  const f = node({ deployed: true, nonce: 3, account: { get_public_key: ["0xabc"] }, strk: 1n });
  const r = await scanStarknet(ACC, { ...opts(f), safeClassHashes: ["0x0123"] });
  assert.equal(r.exposure, "vault");
  assert.match(r.reason, /safe class hashes/);
  assert.ok(!f.methods.includes("starknet_call") || r.chains.every((c) => c.atRisk === 0n));
});
