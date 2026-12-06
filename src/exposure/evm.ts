/**
 * EVM exposure. An externally owned account's address is a hash of its public key; the key itself appears on-chain
 * the first time the account signs a transaction (nonce > 0) or an EIP-7702 authorization (its code is then the
 * delegation designator 0xef0100 || address). One key signs on every EVM chain, so a send on any chain exposes the
 * balances on all of them.
 */
import { jsonRpc, type RpcOptions } from "./rpc.js";
import { EVM_CHAINS, type EvmChain } from "./chains.js";
import type { ChainExposure, ExposureReport } from "./types.js";

/** The LeafVaultFactory, same address on every chain it is deployed on. */
export const LEAF_VAULT_FACTORY = "0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF";
export const IS_VAULT_SELECTOR = "0x652b9b41"; // isVault(address)
const DELEGATION_PREFIX = "0xef0100";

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
    if (!p) return { ...base, status: "unread", reason: `${c.name} did not answer.`, balance: null, atRisk: 0n, error };
    const row = { ...base, nonce: p.nonce, balance: p.balance, atRisk: 0n };
    if (hasPlainCode(p.code)) {
      return p.isLeafVault
        ? { ...row, status: "vault", reason: "A Leaf Vault: it signs with one-time hash-based keys." }
        : { ...row, status: "contract", reason: "A contract: no key of its own, as safe as whoever controls it." };
    }
    if (contractOn.length) {
      if (p.nonce === 0 && p.balance === 0n) return { ...row, status: "empty", reason: "Nothing held here." };
      return { ...row, status: "contract", reason: `A contract on ${contractOn[0].c.name}; no code here yet.` };
    }
    if (isDelegated(p.code)) return { ...row, status: "exposed", atRisk: p.balance, reason: "Carries an EIP-7702 delegation, which it had to sign: the public key is on-chain." };
    if (p.nonce > 0) return { ...row, status: "exposed", atRisk: p.balance, reason: `Sent ${p.nonce} transaction${p.nonce === 1 ? "" : "s"} here: the public key is on-chain.` };
    if (p.balance === 0n) return { ...row, status: "empty", reason: exposedOn.length ? "Nothing held here (the key is public elsewhere)." : "Nothing held and nothing sent." };
    if (exposedOn.length) return { ...row, status: "exposed", atRisk: p.balance, reason: `Never sent here, but the same key sent on ${firstName}, so it is public.` };
    return { ...row, status: "hidden", reason: "Never sent: only a hash of the key is visible until the first send." };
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
