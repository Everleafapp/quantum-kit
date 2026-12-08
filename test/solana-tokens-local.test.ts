/**
 * Raw accounts written by the real SPL Token and Token-2022 programs on a local validator (captured by quantum-move's
 * scripts/e2e-solana-tokens-local.sh). Expectations below are written by hand per case, not taken from the capture.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { base64 } from "@scure/base";
import { newAccountSize, parseMint, parseTokenAccount, tokenProgramName, tokenWarnings } from "../src/exposure/solana-tokens.js";

const fx = JSON.parse(readFileSync(new URL("../../test/vectors/solana-tokens-local.json", import.meta.url), "utf8"));

const WANT: Record<string, { mint: string[]; account: string[]; warnings: string[]; movable: boolean }> = {
  "A classic": { mint: [], account: [], warnings: [], movable: true },
  "B classic, non-associated account": { mint: [], account: [], warnings: [], movable: true },
  "wrapped SOL": { mint: [], account: [], warnings: ["WRAPPED_SOL"], movable: true },
  "C Token-2022 plain": { mint: [], account: ["ImmutableOwner"], warnings: [], movable: true },
  "D transfer fee": { mint: ["TransferFeeConfig"], account: ["ImmutableOwner", "TransferFeeAmount"], warnings: ["TRANSFER_FEE"], movable: true },
  "E permanent delegate": { mint: ["PermanentDelegate"], account: ["ImmutableOwner"], warnings: ["PERMANENT_DELEGATE"], movable: true },
  "F non-transferable": { mint: ["NonTransferable"], account: ["ImmutableOwner", "NonTransferableAccount"], warnings: ["NON_TRANSFERABLE"], movable: false },
  "G transfer hook": { mint: ["TransferHook"], account: ["ImmutableOwner", "TransferHookAccount"], warnings: ["TRANSFER_HOOK"], movable: false },
  "H confidential transfers allowed": { mint: ["ConfidentialTransferMint"], account: ["ImmutableOwner"], warnings: ["CONFIDENTIAL_MINT"], movable: true },
  "I paused": { mint: ["Pausable"], account: ["ImmutableOwner", "PausableAccount"], warnings: ["MINT_PAUSED"], movable: false },
  "J frozen account": { mint: [], account: [], warnings: ["TOKEN_FROZEN"], movable: false },
  "K new accounts frozen": { mint: ["DefaultAccountState"], account: ["ImmutableOwner"], warnings: ["NEW_ACCOUNTS_FROZEN"], movable: true },
  "L delegate approved": { mint: [], account: [], warnings: ["DELEGATE_SET"], movable: true },
};

test("every captured case parses as expected", () => {
  assert.equal(fx.accounts.length, Object.keys(WANT).length);
  const seen = new Set<string>();
  for (const a of fx.accounts) {
    const program = tokenProgramName(a.owner)!;
    const acc = parseTokenAccount(base64.decode(a.data), program);
    const m = fx.mints[acc.mint];
    const mint = parseMint(base64.decode(m.data), tokenProgramName(m.owner)!);
    const want = WANT[m.name];
    assert.ok(want, m.name);
    seen.add(m.name);
    // Token-2022 mints may carry extensions the CLI adds on its own (for example metadata); require the ones we set.
    for (const e of want.mint) assert.ok(mint.extensions.includes(e), `${m.name}: mint ${e}`);
    assert.deepEqual(acc.extensions, want.account, m.name);
    const w = tokenWarnings(acc, mint, 0n).map((x) => x.code);
    assert.deepEqual(w, want.warnings, m.name);
    assert.equal(!tokenWarnings(acc, mint, 0n).some((x) => x.level === "block"), want.movable, m.name);
    // A new associated account for this mint has exactly the size of the owner's (all of these are associated, but B).
    if (m.name !== "B classic, non-associated account" && m.name !== "wrapped SOL") assert.equal(newAccountSize(mint), base64.decode(a.data).length, m.name);
  }
  assert.equal(seen.size, Object.keys(WANT).length);
});

test("captured transfer-fee mint: 100 bps, maximum 5,000", () => {
  const d = Object.values(fx.mints).find((m: any) => m.name === "D transfer fee") as any;
  const mint = parseMint(base64.decode(d.data), "token-2022");
  assert.equal(mint.transferFee!.newer.basisPoints, 100);
  assert.equal(mint.transferFee!.newer.maximumFee, 5000n);
});
