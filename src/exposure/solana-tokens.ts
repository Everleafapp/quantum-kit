/**
 * SPL Token and Token-2022 holdings of a Solana owner, read from raw account bytes (no RPC-side parsing), with the
 * Token-2022 extensions that decide whether a holding can be moved, and at what cost.
 *
 * Layouts (both programs share the base layouts; Token-2022 appends an account-type byte at offset 165 and then
 * type-length-value extensions):
 *   mint     82 bytes: mint authority COption<Pubkey> (36), supply u64, decimals u8, initialized u8,
 *            freeze authority COption<Pubkey> (36)
 *   account 165 bytes: mint (32), owner (32), amount u64, delegate COption<Pubkey> (36), state u8,
 *            is_native COption<u64> (12), delegated amount u64, close authority COption<Pubkey> (36)
 *   TLV      from offset 166: type u16 LE, length u16 LE, value
 */
import { base58, base64 } from "@scure/base";
import { jsonRpc, type RpcOptions } from "./rpc.js";

export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const ASSOCIATED_TOKEN_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
/** The wrapped-SOL mint of the classic token program. */
export const NATIVE_MINT = "So11111111111111111111111111111111111111112";

export type TokenProgramName = "spl-token" | "token-2022";

export function tokenProgramName(programId: string): TokenProgramName | null {
  return programId === TOKEN_PROGRAM ? "spl-token" : programId === TOKEN_2022_PROGRAM ? "token-2022" : null;
}

export function tokenProgramId(p: TokenProgramName): string {
  return p === "spl-token" ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM;
}

/** Token-2022 extension types (spl-token-2022 interface, `ExtensionType`). */
export const EXTENSION_NAMES: Record<number, string> = {
  1: "TransferFeeConfig",
  2: "TransferFeeAmount",
  3: "MintCloseAuthority",
  4: "ConfidentialTransferMint",
  5: "ConfidentialTransferAccount",
  6: "DefaultAccountState",
  7: "ImmutableOwner",
  8: "MemoTransfer",
  9: "NonTransferable",
  10: "InterestBearingConfig",
  11: "CpiGuard",
  12: "PermanentDelegate",
  13: "NonTransferableAccount",
  14: "TransferHook",
  15: "TransferHookAccount",
  16: "ConfidentialTransferFeeConfig",
  17: "ConfidentialTransferFeeAmount",
  18: "MetadataPointer",
  19: "TokenMetadata",
  20: "GroupPointer",
  21: "TokenGroup",
  22: "GroupMemberPointer",
  23: "TokenGroupMember",
  24: "ConfidentialMintBurn",
  25: "ScaledUiAmount",
  26: "Pausable",
  27: "PausableAccount",
  28: "PermissionedBurn",
};

const ACCOUNT_STATES = ["uninitialized", "initialized", "frozen"] as const;
export type TokenAccountState = (typeof ACCOUNT_STATES)[number];

export interface TransferFee {
  epoch: bigint;
  maximumFee: bigint;
  basisPoints: number;
}

export interface MintInfo {
  program: TokenProgramName;
  decimals: number;
  supply: bigint;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  /** Token-2022 extension names on the mint. */
  extensions: string[];
  transferFee?: { older: TransferFee; newer: TransferFee };
  /** Set only when the hook program is not the zero address. */
  transferHookProgram?: string;
  permanentDelegate?: string;
  defaultAccountState?: TokenAccountState;
  paused?: boolean;
  /** Bytes of the account data, for the rent of new accounts of this mint. */
  size: number;
}

export interface TokenAccountInfo {
  program: TokenProgramName;
  mint: string;
  owner: string;
  amount: bigint;
  delegate: string | null;
  delegatedAmount: bigint;
  state: TokenAccountState;
  /** Wrapped SOL: the account's rent-exempt reserve; null for ordinary tokens. */
  nativeReserve: bigint | null;
  closeAuthority: string | null;
  /** Token-2022 extension names on the account. */
  extensions: string[];
  /** Fees withheld in this account (Token-2022 TransferFeeAmount); they block closing it. */
  withheldFees: bigint;
}

const u64 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(o, true);
const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(o, true);
const u16 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint16(o, true);
const key = (b: Uint8Array, o: number) => base58.encode(b.subarray(o, o + 32));
/** COption<Pubkey>: u32 tag (0 none, 1 some) then 32 bytes. */
const coptKey = (b: Uint8Array, o: number) => (u32(b, o) === 1 ? key(b, o + 4) : null);
/** OptionalNonZeroPubkey: 32 bytes, all zero means none. */
const nzKey = (b: Uint8Array, o: number) => (b.subarray(o, o + 32).some((x) => x !== 0) ? key(b, o) : null);

function tlv(data: Uint8Array, expectType: number): { type: number; value: Uint8Array }[] {
  if (data.length <= 165) return [];
  if (data[165] !== expectType) throw new Error(`unexpected Token-2022 account type ${data[165]}`);
  const out: { type: number; value: Uint8Array }[] = [];
  let o = 166;
  while (o + 4 <= data.length) {
    const type = u16(data, o);
    const len = u16(data, o + 2);
    if (type === 0) break;
    if (o + 4 + len > data.length) throw new Error("truncated Token-2022 extension");
    out.push({ type, value: data.subarray(o + 4, o + 4 + len) });
    o += 4 + len;
  }
  return out;
}

const extName = (t: number) => EXTENSION_NAMES[t] ?? `Unknown(${t})`;
const fee = (v: Uint8Array, o: number): TransferFee => ({ epoch: u64(v, o), maximumFee: u64(v, o + 8), basisPoints: u16(v, o + 16) });

export function parseMint(data: Uint8Array, program: TokenProgramName): MintInfo {
  if (data.length < 82) throw new Error("not a token mint");
  const m: MintInfo = {
    program,
    mintAuthority: coptKey(data, 0),
    supply: u64(data, 36),
    decimals: data[44],
    freezeAuthority: coptKey(data, 46),
    extensions: [],
    size: data.length,
  };
  if (data[45] !== 1) throw new Error("mint not initialized");
  if (program === "spl-token" || data.length <= 82) return m;
  for (const e of tlv(data, 1)) {
    m.extensions.push(extName(e.type));
    const v = e.value;
    if (e.type === 1 && v.length >= 108) m.transferFee = { older: fee(v, 72), newer: fee(v, 90) };
    if (e.type === 14 && v.length >= 64) {
      const p = nzKey(v, 32);
      if (p) m.transferHookProgram = p;
    }
    if (e.type === 12 && v.length >= 32) {
      const d = nzKey(v, 0);
      if (d) m.permanentDelegate = d;
    }
    if (e.type === 6 && v.length >= 1) m.defaultAccountState = ACCOUNT_STATES[v[0]] ?? "uninitialized";
    if (e.type === 26 && v.length >= 33) m.paused = v[32] !== 0;
  }
  return m;
}

export function parseTokenAccount(data: Uint8Array, program: TokenProgramName): TokenAccountInfo {
  if (data.length < 165) throw new Error("not a token account");
  const nativeTag = u32(data, 109);
  const a: TokenAccountInfo = {
    program,
    mint: key(data, 0),
    owner: key(data, 32),
    amount: u64(data, 64),
    delegate: coptKey(data, 72),
    state: ACCOUNT_STATES[data[108]] ?? "uninitialized",
    nativeReserve: nativeTag === 1 ? u64(data, 113) : null,
    delegatedAmount: u64(data, 121),
    closeAuthority: coptKey(data, 129),
    extensions: [],
    withheldFees: 0n,
  };
  if (program === "spl-token" || data.length <= 165) return a;
  for (const e of tlv(data, 2)) {
    a.extensions.push(extName(e.type));
    if (e.type === 2 && e.value.length >= 8) a.withheldFees = u64(e.value, 0);
  }
  return a;
}

/** The transfer fee for `amount` at `epoch` (Token-2022 rule: ceil(amount x bps / 10,000), capped at the maximum). */
export function transferFeeFor(m: MintInfo, amount: bigint, epoch: bigint): bigint {
  if (!m.transferFee) return 0n;
  const f = epoch >= m.transferFee.newer.epoch ? m.transferFee.newer : m.transferFee.older;
  if (f.basisPoints === 0 || amount === 0n) return 0n;
  const raw = (amount * BigInt(f.basisPoints) + 9_999n) / 10_000n;
  return raw < f.maximumFee ? raw : f.maximumFee;
}

export type TokenWarningCode =
  | "TOKEN_FROZEN"
  | "MINT_PAUSED"
  | "NON_TRANSFERABLE"
  | "TRANSFER_HOOK"
  | "TRANSFER_FEE"
  | "PERMANENT_DELEGATE"
  | "CONFIDENTIAL_BALANCE"
  | "CONFIDENTIAL_MINT"
  | "NEW_ACCOUNTS_FROZEN"
  | "DELEGATE_SET"
  | "WRAPPED_SOL"
  | "DISPLAY_AMOUNT_DIFFERS"
  | "UNKNOWN_EXTENSION";

export interface TokenWarning {
  code: TokenWarningCode;
  /** block: a move cannot be planned; warn: it can, with a cost or a caveat; info: worth knowing. */
  level: "block" | "warn" | "info";
  message: string;
}

/** What stops or changes a move of this holding. */
export function tokenWarnings(a: TokenAccountInfo, m: MintInfo | null, epoch: bigint | null): TokenWarning[] {
  const w: TokenWarning[] = [];
  if (a.state === "frozen") w.push({ code: "TOKEN_FROZEN", level: "block", message: "This token account is frozen by the mint's freeze authority: nothing can move out until it is thawed." });
  if (a.extensions.includes("ConfidentialTransferAccount"))
    w.push({ code: "CONFIDENTIAL_BALANCE", level: "warn", message: "This account is set up for confidential transfers: it may also hold an encrypted balance this scan cannot read and a plain transfer cannot move." });
  if (a.delegate) w.push({ code: "DELEGATE_SET", level: "info", message: `A delegate (${a.delegate}) may spend up to ${a.delegatedAmount} base units from this account; moving the tokens to a new account ends that.` });
  if (a.nativeReserve !== null) w.push({ code: "WRAPPED_SOL", level: "info", message: "Wrapped SOL: closing the account moves it as plain SOL, together with the account's rent." });
  if (!m) return w;
  if (m.paused) w.push({ code: "MINT_PAUSED", level: "block", message: "The mint is paused: transfers fail until its pause authority resumes it." });
  if (m.extensions.includes("NonTransferable")) w.push({ code: "NON_TRANSFERABLE", level: "block", message: "A non-transferable (soulbound) token: it cannot be moved to another owner." });
  if (m.transferHookProgram)
    w.push({ code: "TRANSFER_HOOK", level: "block", message: `Transfers call a hook program (${m.transferHookProgram}) that needs extra accounts this planner does not resolve: move it with a wallet that supports transfer hooks.` });
  if (m.transferFee) {
    const f = epoch !== null ? transferFeeFor(m, a.amount, epoch) : null;
    w.push({ code: "TRANSFER_FEE", level: "warn", message: f !== null ? `The mint charges a transfer fee: moving ${a.amount} base units costs ${f} of them.` : "The mint charges a transfer fee on every move." });
  }
  if (m.permanentDelegate)
    w.push({ code: "PERMANENT_DELEGATE", level: "warn", message: `The mint has a permanent delegate (${m.permanentDelegate}) that can move or burn these tokens in any account, including the new one. Moving does not change that.` });
  if (m.extensions.includes("ConfidentialTransferMint")) w.push({ code: "CONFIDENTIAL_MINT", level: "info", message: "The mint allows confidential transfers; only public balances are counted and moved here." });
  if (m.defaultAccountState === "frozen")
    w.push({ code: "NEW_ACCOUNTS_FROZEN", level: "warn", message: "New token accounts for this mint start frozen: a transfer into a new account fails until the issuer thaws it. Use a destination whose account for this mint already exists and is not frozen." });
  if (m.extensions.includes("InterestBearingConfig") || m.extensions.includes("ScaledUiAmount"))
    w.push({ code: "DISPLAY_AMOUNT_DIFFERS", level: "info", message: "Wallets show this token with interest or a multiplier applied; amounts here are raw base units." });
  const unknown = [...m.extensions, ...a.extensions].filter((e) => e.startsWith("Unknown("));
  if (unknown.length) w.push({ code: "UNKNOWN_EXTENSION", level: "warn", message: `Extensions this kit does not know (${unknown.join(", ")}): check the token before moving it.` });
  return w;
}

export interface SolanaTokenHolding {
  program: TokenProgramName;
  /** The token account (not necessarily the associated one). */
  account: string;
  mint: string;
  amount: bigint;
  decimals: number | null;
  state: TokenAccountState;
  /** Token-2022 extensions on the account and on its mint. */
  extensions: string[];
  /** Fees withheld in the account (Token-2022); they block closing it. */
  withheldFees: bigint;
  /** Wrapped SOL: the account's rent-exempt reserve; null for ordinary tokens. */
  nativeReserve: bigint | null;
  closeAuthority: string | null;
  /** Bytes a new account of this mint takes (for its rent), when the mint was read. */
  mintAccountSize?: number;
  /** Token-2022 transfer fee for moving the whole amount at the current epoch (0 when the mint has none). */
  transferFee: bigint;
  /** The mint's permanent delegate, if any. */
  permanentDelegate?: string;
  warnings: TokenWarning[];
  /** false when a warning blocks a move. */
  movable: boolean;
}

/** Bytes of a new associated token account for this mint (Token-2022 adds the extensions the mint requires). */
export function newAccountSize(m: MintInfo): number {
  if (m.program === "spl-token") return 165;
  let n = 165 + 1 + 4; // account type, ImmutableOwner (associated accounts always have it)
  if (m.extensions.includes("TransferFeeConfig")) n += 4 + 8;
  if (m.extensions.includes("NonTransferable")) n += 4;
  if (m.extensions.includes("TransferHook")) n += 4 + 1;
  if (m.extensions.includes("Pausable")) n += 4;
  return n;
}

export interface SolanaTokenScanOptions extends RpcOptions {
  rpcs: readonly string[];
}

type RpcAccount = { pubkey: string; account: { data: [string, string]; owner: string } };

/** Every SPL Token and Token-2022 account of `owner`, with mint data, extensions and warnings. Read-only. */
export async function scanSolanaTokens(owner: string, o: SolanaTokenScanOptions): Promise<SolanaTokenHolding[]> {
  const [classic, t22, epochInfo] = await Promise.all([
    jsonRpc<{ value: RpcAccount[] }>(o.rpcs, "getTokenAccountsByOwner", [owner, { programId: TOKEN_PROGRAM }, { encoding: "base64", commitment: "confirmed" }], o),
    jsonRpc<{ value: RpcAccount[] }>(o.rpcs, "getTokenAccountsByOwner", [owner, { programId: TOKEN_2022_PROGRAM }, { encoding: "base64", commitment: "confirmed" }], o),
    jsonRpc<{ epoch: number }>(o.rpcs, "getEpochInfo", [{ commitment: "confirmed" }], o).catch(() => null),
  ]);
  const accounts = [...classic.value, ...t22.value].map((r) => {
    const program = tokenProgramName(r.account.owner);
    if (!program) throw new Error(`unexpected token account owner ${r.account.owner}`);
    return { address: r.pubkey, info: parseTokenAccount(base64ToBytes(r.account.data[0]), program) };
  });
  const mints = [...new Set(accounts.map((a) => a.info.mint))];
  const mintInfo = new Map<string, MintInfo>();
  for (let i = 0; i < mints.length; i += 100) {
    const batch = mints.slice(i, i + 100);
    const r = await jsonRpc<{ value: ({ data: [string, string]; owner: string } | null)[] }>(o.rpcs, "getMultipleAccounts", [batch, { encoding: "base64", commitment: "confirmed" }], o);
    r.value.forEach((acc, j) => {
      const program = acc ? tokenProgramName(acc.owner) : null;
      if (acc && program) {
        try {
          mintInfo.set(batch[j], parseMint(base64ToBytes(acc.data[0]), program));
        } catch {
          // An unreadable mint leaves decimals unknown; the holding is reported but not movable.
        }
      }
    });
  }
  const epoch = epochInfo ? BigInt(epochInfo.epoch) : null;
  return accounts
    .map(({ address, info }) => {
      const m = mintInfo.get(info.mint) ?? null;
      const warnings = tokenWarnings(info, m, epoch);
      if (!m) warnings.push({ code: "UNKNOWN_EXTENSION", level: "block", message: "The mint could not be read, so its decimals and rules are unknown." });
      return {
        program: info.program,
        account: address,
        mint: info.mint,
        amount: info.amount,
        decimals: m?.decimals ?? null,
        state: info.state,
        extensions: [...new Set([...(m?.extensions ?? []), ...info.extensions])],
        withheldFees: info.withheldFees,
        nativeReserve: info.nativeReserve,
        closeAuthority: info.closeAuthority,
        ...(m ? { mintAccountSize: newAccountSize(m) } : {}),
        transferFee: m && epoch !== null ? transferFeeFor(m, info.amount, epoch) : 0n,
        ...(m?.permanentDelegate ? { permanentDelegate: m.permanentDelegate } : {}),
        warnings,
        movable: !warnings.some((w) => w.level === "block"),
      };
    })
    .sort((a, b) => (a.amount === b.amount ? a.account.localeCompare(b.account) : a.amount > b.amount ? -1 : 1));
}

function base64ToBytes(s: string): Uint8Array {
  return base64.decode(s);
}
