/**
 * EVM exposure. An externally owned account's address is a hash of its public key; the key itself appears on-chain
 * the first time the account signs a transaction (nonce > 0) or an EIP-7702 authorization (its code is then the
 * delegation designator 0xef0100 || address). One key signs on every EVM chain, so a send on any chain exposes the
 * balances on all of them.
 */
import { jsonRpc, type RpcOptions } from "./rpc.js";

const DELEGATION_PREFIX = "0xef0100";
import { EVM_CHAINS, type EvmChain } from "./chains.js";
import type { ChainExposure, ExposureCode, ExposureReport } from "./types.js";

/**
 * The longer explanation behind each EVM exposure code. EIP-7702 gets its own: delegating an account to a contract
 * (even to a post-quantum verifier) does not retire the account's ECDSA key. The key signed the authorization, so it
 * is on-chain, and it can still send, re-delegate or clear the delegation at any time.
 */
export const EXPOSURE_EXPLANATIONS: Readonly<Record<ExposureCode, string>> = {
  EVM_SENT: "The account has sent transactions. Every signed transaction carries a signature from which the public key can be recovered, so the key is on-chain.",
  EVM_7702_DELEGATED:
    "The account carries an EIP-7702 delegation. The account's own ECDSA key signed that authorization, so the key is on-chain, and the key keeps full control: it can still send, re-delegate or remove the delegation. Delegating to a contract, even one that checks post-quantum signatures, does not retire the key. Only moving the funds to an account without an elliptic-curve key does.",
  EVM_KEY_SHOWN_ON_OTHER_CHAIN: "The account never sent on this chain, but one key signs on every EVM chain and it was shown on another one.",
  EVM_NEVER_SENT: "The account never sent anything on any chain read: only the address, a hash of the key, is public. The first send shows the key.",
  EVM_CONTRACT: "A contract has no key of its own. It is as safe as whoever can control it (owners, admins, upgrade keys).",
  EVM_CONTRACT_ON_OTHER_CHAIN: "The address holds a contract on another chain; it has no code on this one yet.",
  LEAF_VAULT: "A Leaf Vault: actions need a WOTS+ one-time signature checked by the contract. No elliptic-curve key controls it.",
  EMPTY: "Nothing held here.",
  UNREAD: "The chain did not answer.",
};

/** The address an EIP-7702 delegation designator points to (0xef0100 || address), or undefined. */
export function delegationTarget(code: string): string | undefined {
  const c = code.toLowerCase();
  return c.startsWith(DELEGATION_PREFIX) && c.length === 48 ? "0x" + c.slice(8) : undefined;
}

/** The LeafVaultFactory, same address on every chain it is deployed on. */
export const LEAF_VAULT_FACTORY = "0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF";
export const IS_VAULT_SELECTOR = "0x652b9b41"; // isVault(address)

export const isEvmAddress = (a: string): boolean => /^0x[0-9a-fA-F]{40}$/.test(a);

export interface EvmScanOptions extends RpcOptions {
  /** Chains to read (default: all of EVM_CHAINS). */
  chains?: readonly EvmChain[];
  /** Replace a chain's RPC list: { bsc: ["https://my-node"] }. */
  rpcs?: Record<string, string[]>;
}

export interface EvmProbe {
  nonce: number;
  balance: bigint;
  code: string;
  isLeafVault: boolean;
}

export const isDelegated = (code: string): boolean => code.toLowerCase().startsWith(DELEGATION_PREFIX);
export const hasPlainCode = (code: string): boolean => code !== "0x" && code !== "0x0" && code !== "" && !isDelegated(code);

/** Read nonce, balance and code of one address on one chain (and whether it is a Leaf Vault). */
export async function probeEvm(chain: EvmChain, address: string, o: EvmScanOptions = {}): Promise<EvmProbe> {
  const urls = o.rpcs?.[chain.id] ?? chain.rpcs;
  const [n, b, code] = await Promise.all([
    jsonRpc<string>(urls, "eth_getTransactionCount", [address, "latest"], o),
    jsonRpc<string>(urls, "eth_getBalance", [address, "latest"], o),
    jsonRpc<string>(urls, "eth_getCode", [address, "latest"], o),
  ]);
  let isLeafVault = false;
  if (hasPlainCode(code ?? "0x") && chain.leafVault) {
    const data = IS_VAULT_SELECTOR + address.slice(2).toLowerCase().padStart(64, "0");
    const r = await jsonRpc<string>(urls, "eth_call", [{ to: LEAF_VAULT_FACTORY, data }, "latest"], o).catch(() => "0x");
    isLeafVault = /^0x0*1$/.test(r ?? "");
  }
  return { nonce: Number(BigInt(n)), balance: BigInt(b), code: code ?? "0x", isLeafVault };
}

/** Scan one EVM address on every configured chain. */
export async function scanEvm(address: string, o: EvmScanOptions = {}): Promise<ExposureReport> {
  if (!isEvmAddress(address)) throw new Error("not an EVM address");
  const chains = o.chains ?? EVM_CHAINS;
  const probes = await Promise.all(
    chains.map(async (c) => {
      try {
        return { c, p: await probeEvm(c, address, o) as EvmProbe | null, error: undefined as string | undefined };
      } catch (e) {
        return { c, p: null, error: String((e as Error)?.message ?? e) };
      }
    }),
  );
  const contractOn = probes.filter((x) => x.p && hasPlainCode(x.p.code));
  const vaultAnywhere = contractOn.some((x) => x.p!.isLeafVault);
  const exposedOn = contractOn.length ? [] : probes.filter((x) => x.p && (x.p.nonce > 0 || isDelegated(x.p.code))).map((x) => x.c.id);
  const firstName = exposedOn.length ? chains.find((c) => c.id === exposedOn[0])!.name : "";

  const rows: ChainExposure[] = probes.map(({ c, p, error }) => {
    const base = { chain: c.id, name: c.name, symbol: c.symbol, decimals: c.decimals };
    if (!p) return { ...base, status: "unread", code: "UNREAD", reason: `${c.name} did not answer.`, balance: null, atRisk: 0n, error };
    const row = { ...base, nonce: p.nonce, balance: p.balance, atRisk: 0n };
    if (hasPlainCode(p.code)) {
      return p.isLeafVault
        ? { ...row, status: "vault", code: "LEAF_VAULT", reason: "A Leaf Vault: it signs with one-time hash-based keys." }
        : { ...row, status: "contract", code: "EVM_CONTRACT", reason: "A contract: no key of its own, as safe as whoever controls it." };
    }
    if (contractOn.length) {
      if (p.nonce === 0 && p.balance === 0n) return { ...row, status: "empty", code: "EMPTY", reason: "Nothing held here." };
      return { ...row, status: "contract", code: "EVM_CONTRACT_ON_OTHER_CHAIN", reason: `A contract on ${contractOn[0].c.name}; no code here yet.` };
    }
    if (isDelegated(p.code)) {
      return {
        ...row,
        status: "exposed",
        code: "EVM_7702_DELEGATED",
        delegatedTo: delegationTarget(p.code),
        atRisk: p.balance,
        reason: "Carries an EIP-7702 delegation, which its own key signed: the public key is on-chain and still controls the account.",
      };
    }
    if (p.nonce > 0) return { ...row, status: "exposed", code: "EVM_SENT", atRisk: p.balance, reason: `Sent ${p.nonce} transaction${p.nonce === 1 ? "" : "s"} here: the public key is on-chain.` };
    if (p.balance === 0n) return { ...row, status: "empty", code: "EMPTY", reason: exposedOn.length ? "Nothing held here (the key is public elsewhere)." : "Nothing held and nothing sent." };
    if (exposedOn.length) return { ...row, status: "exposed", code: "EVM_KEY_SHOWN_ON_OTHER_CHAIN", atRisk: p.balance, reason: `Never sent here, but the same key sent on ${firstName}, so it is public.` };
    return { ...row, status: "hidden", code: "EVM_NEVER_SENT", reason: "Never sent: only a hash of the key is visible until the first send." };
  });

  const exposure = vaultAnywhere ? "vault" : contractOn.length ? "contract" : exposedOn.length ? "exposed" : probes.every((x) => !x.p) ? "unknown" : "hidden";
  const reason =
    exposure === "vault"
      ? "A Leaf Vault: controlled by hash-based one-time keys, not by an elliptic-curve key."
      : exposure === "contract"
        ? "A contract: it has no key of its own, so its safety depends on whoever controls it."
        : exposure === "exposed"
          ? `The public key is on-chain (sent on ${exposedOn.join(", ")}). One key signs on every EVM chain, so every balance below is under an exposed key.`
          : exposure === "unknown"
            ? "No chain answered."
            : "Nothing sent from this address on any chain read: its public key is still hidden behind a hash.";
  return { address, family: "evm", exposure, reason, exposedOn, chains: rows, checkedAt: Date.now() };
}
