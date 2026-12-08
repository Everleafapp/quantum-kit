import { test } from "node:test";
import assert from "node:assert/strict";
import { base58, base64 } from "@scure/base";
import {
  parseMint,
  parseTokenAccount,
  scanSolanaTokens,
  tokenWarnings,
  transferFeeFor,
  newAccountSize,
  TOKEN_PROGRAM,
  TOKEN_2022_PROGRAM,
} from "../src/exposure/solana-tokens.js";
import { scanSolana } from "../src/exposure/solana.js";
import { mockRpc } from "./mockrpc.js";

const K = (n: number) => new Uint8Array(32).fill(n);
const k58 = (n: number) => base58.encode(K(n));
const OWNER = k58(1);

function u64(v: bigint) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, v, true);
  return b;
}
function u32(v: number) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, true);
  return b;
}
function u16(v: number) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v, true);
  return b;
}
const cat = (...p: Uint8Array[]) => {
  const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of p) o.set(x, (i += x.length) - x.length);
  return o;
};
const copt = (k?: Uint8Array) => (k ? cat(u32(1), k) : cat(u32(0), new Uint8Array(32)));
const ext = (type: number, value: Uint8Array) => cat(u16(type), u16(value.length), value);

function mint(decimals: number, exts: Uint8Array[] = [], freeze?: Uint8Array) {
  const base = cat(copt(K(9)), u64(1_000_000n), Uint8Array.of(decimals, 1), copt(freeze));
  if (!exts.length) return base;
  return cat(base, new Uint8Array(165 - 82), Uint8Array.of(1), ...exts);
}
function account(m: Uint8Array, owner: Uint8Array, amount: bigint, o: { state?: number; delegate?: Uint8Array; native?: bigint; exts?: Uint8Array[] } = {}) {
  const base = cat(m, owner, u64(amount), copt(o.delegate), Uint8Array.of(o.state ?? 1), o.native !== undefined ? cat(u32(1), u64(o.native)) : cat(u32(0), u64(0n)), u64(0n), copt());
  if (!o.exts) return base;
  return cat(base, Uint8Array.of(2), ...o.exts);
}
const fee = (epoch: bigint, max: bigint, bps: number) => cat(u64(epoch), u64(max), u16(bps));

test("classic mint and account", () => {
  const m = parseMint(mint(6), "spl-token");
  assert.equal(m.decimals, 6);
  assert.equal(m.supply, 1_000_000n);
  assert.equal(m.mintAuthority, k58(9));
  assert.equal(m.freezeAuthority, null);
  assert.equal(newAccountSize(m), 165);
  const a = parseTokenAccount(account(K(5), K(1), 42n), "spl-token");
  assert.equal(a.mint, k58(5));
  assert.equal(a.owner, OWNER);
  assert.equal(a.amount, 42n);
  assert.equal(a.state, "initialized");
  assert.equal(a.nativeReserve, null);
  assert.deepEqual(tokenWarnings(a, m, 1n), []);
});

test("Token-2022 extensions: fee, hook, delegate, default state, pause, confidential", () => {
  const exts = [
    ext(1, cat(K(0), K(0), u64(0n), fee(0n, 5000n, 100), fee(10n, 9n, 200))),
    ext(14, cat(K(3), K(4))),
    ext(12, K(6)),
    ext(6, Uint8Array.of(2)),
    ext(26, cat(K(7), Uint8Array.of(1))),
    ext(4, cat(K(0), Uint8Array.of(1), K(0))),
  ];
  const m = parseMint(mint(9, exts), "token-2022");
  assert.deepEqual(m.extensions, ["TransferFeeConfig", "TransferHook", "PermanentDelegate", "DefaultAccountState", "Pausable", "ConfidentialTransferMint"]);
  assert.equal(m.transferHookProgram, k58(4));
  assert.equal(m.permanentDelegate, k58(6));
  assert.equal(m.defaultAccountState, "frozen");
  assert.equal(m.paused, true);
  // older fee (100 bps, max 5000) before epoch 10, newer (200 bps, max 9) from epoch 10
  assert.equal(transferFeeFor(m, 1_000_000n, 3n), 5000n);
  assert.equal(transferFeeFor(m, 10_001n, 3n), 101n); // ceil(10,001 x 100 / 10,000)
  assert.equal(transferFeeFor(m, 10_000n, 3n), 100n);
  assert.equal(transferFeeFor(m, 1_000_000n, 10n), 9n);
  assert.equal(transferFeeFor(m, 0n, 3n), 0n);
  assert.equal(newAccountSize(m), 165 + 1 + 4 + 12 + 5 + 4);
  const a = parseTokenAccount(account(K(5), K(1), 1_000_000n, { exts: [ext(7, new Uint8Array()), ext(2, u64(77n)), ext(5, new Uint8Array(10))] }), "token-2022");
  assert.deepEqual(a.extensions, ["ImmutableOwner", "TransferFeeAmount", "ConfidentialTransferAccount"]);
  assert.equal(a.withheldFees, 77n);
  const codes = tokenWarnings(a, m, 3n).map((w) => `${w.level}:${w.code}`);
  assert.deepEqual(codes, [
    "warn:CONFIDENTIAL_BALANCE",
    "block:MINT_PAUSED",
    "block:TRANSFER_HOOK",
    "warn:TRANSFER_FEE",
    "warn:PERMANENT_DELEGATE",
    "info:CONFIDENTIAL_MINT",
    "warn:NEW_ACCOUNTS_FROZEN",
  ]);
  assert.match(tokenWarnings(a, m, 3n).find((w) => w.code === "TRANSFER_FEE")!.message, /costs 5000/);
});

test("a hook extension with no program is not a hook; non-transferable and frozen block", () => {
  const m = parseMint(mint(0, [ext(14, cat(K(3), K(0))), ext(9, new Uint8Array())]), "token-2022");
  assert.equal(m.transferHookProgram, undefined);
  const a = parseTokenAccount(account(K(5), K(1), 1n, { state: 2, exts: [ext(13, new Uint8Array())] }), "token-2022");
  const codes = tokenWarnings(a, m, 0n).map((w) => w.code);
  assert.deepEqual(codes, ["TOKEN_FROZEN", "NON_TRANSFERABLE"]);
});

test("wrapped SOL, delegates and unknown extensions", () => {
  const a = parseTokenAccount(account(K(5), K(1), 5n, { native: 2_039_280n, delegate: K(8) }), "spl-token");
  assert.equal(a.nativeReserve, 2_039_280n);
  assert.deepEqual(tokenWarnings(a, parseMint(mint(9), "spl-token"), 0n).map((w) => w.code), ["DELEGATE_SET", "WRAPPED_SOL"]);
  const m = parseMint(mint(0, [ext(999, new Uint8Array(3))]), "token-2022");
  assert.deepEqual(m.extensions, ["Unknown(999)"]);
  assert.equal(tokenWarnings(parseTokenAccount(account(K(5), K(1), 1n), "token-2022"), m, 0n)[0].code, "UNKNOWN_EXTENSION");
  assert.throws(() => parseMint(new Uint8Array(10), "spl-token"));
  assert.throws(() => parseTokenAccount(cat(account(K(5), K(1), 1n), Uint8Array.of(1)), "token-2022"), /account type/);
});

function tokenRpc(extra?: (m: string, p: any[]) => unknown) {
  const mints: Record<string, { data: Uint8Array; owner: string }> = {
    [k58(5)]: { data: mint(6), owner: TOKEN_PROGRAM },
    [k58(6)]: { data: mint(2, [ext(9, new Uint8Array())]), owner: TOKEN_2022_PROGRAM },
  };
  return mockRpc((_u, m, p) => {
    const x = extra?.(m, p);
    if (x !== undefined) return x;
    if (m === "getBalance") return { value: 1_000_000_000 };
    if (m === "getEpochInfo") return { epoch: 5 };
    if (m === "getTokenAccountsByOwner") {
      assert.equal(p[2].encoding, "base64");
      if (p[1].programId === TOKEN_PROGRAM)
        return { value: [{ pubkey: k58(20), account: { owner: TOKEN_PROGRAM, data: [base64.encode(account(K(5), K(1), 7n)), "base64"] } }] };
      return { value: [{ pubkey: k58(21), account: { owner: TOKEN_2022_PROGRAM, data: [base64.encode(account(K(6), K(1), 9n, { exts: [ext(7, new Uint8Array()), ext(13, new Uint8Array())] })), "base64"] } }] };
    }
    if (m === "getMultipleAccounts") return { value: p[0].map((k: string) => (mints[k] ? { owner: mints[k].owner, data: [base64.encode(mints[k].data), "base64"] } : null)) };
    throw new Error(`unexpected ${m}`);
  });
}

test("scanSolanaTokens: both programs, mints read, movable flags", async () => {
  const t = await scanSolanaTokens(OWNER, { fetch: tokenRpc(), rpcs: ["https://sol.rpc"] });
  assert.equal(t.length, 2);
  const [soul, plain] = t; // sorted by amount, largest first
  assert.equal(soul.program, "token-2022");
  assert.equal(soul.movable, false);
  assert.deepEqual(soul.extensions, ["NonTransferable", "ImmutableOwner", "NonTransferableAccount"]);
  assert.equal(plain.program, "spl-token");
  assert.equal(plain.decimals, 6);
  assert.equal(plain.amount, 7n);
  assert.equal(plain.movable, true);
  assert.equal(plain.transferFee, 0n);
  assert.equal(plain.mintAccountSize, 165);
});

test("scanSolana includes tokens by default, skips them on request, and survives a token read failure", async () => {
  const r = await scanSolana(OWNER, { fetch: tokenRpc(), rpcs: ["https://sol.rpc"] });
  assert.equal(r.chains[0].tokens?.length, 2);
  const off = tokenRpc();
  const r2 = await scanSolana(OWNER, { fetch: off, rpcs: ["https://sol.rpc"], tokens: false });
  assert.equal(r2.chains[0].tokens, undefined);
  assert.deepEqual(off.calls, ["https://sol.rpc getBalance"]);
  const bad = tokenRpc((m) => {
    if (m === "getTokenAccountsByOwner") throw new Error("no index");
  });
  const r3 = await scanSolana(OWNER, { fetch: bad, rpcs: ["https://sol.rpc"] });
  assert.equal(r3.chains[0].balance, 1_000_000_000n);
  assert.match(r3.chains[0].tokensError ?? "", /getTokenAccountsByOwner failed/);
});
