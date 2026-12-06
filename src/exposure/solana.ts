/**
 * Solana exposure. A Solana address is the account's ed25519 public key itself, so every key-controlled Solana
 * address is exposed from the moment it exists, whether or not it ever sent anything.
 */
import { base58 } from "@scure/base";
import { jsonRpc, type RpcOptions } from "./rpc.js";
import { SOLANA_RPCS } from "./chains.js";
import type { ExposureReport } from "./types.js";

export function isSolanaAddress(a: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return false;
  try {
    return base58.decode(a).length === 32;
  } catch {
    return false;
  }
}

export interface SolanaScanOptions extends RpcOptions {
  rpcs?: readonly string[];
}

export async function scanSolana(address: string, o: SolanaScanOptions = {}): Promise<ExposureReport> {
  if (!isSolanaAddress(address)) throw new Error("not a Solana address");
  const base = { chain: "solana", name: "Solana", symbol: "SOL", decimals: 9 };
  const reason = "A Solana address is its public key, so it is always exposed.";
  let row;
  try {
    const r = await jsonRpc<{ value: number }>(o.rpcs ?? SOLANA_RPCS, "getBalance", [address, { commitment: "confirmed" }], o);
    const balance = BigInt(r.value);
    row = { ...base, status: "exposed" as const, reason, balance, atRisk: balance };
  } catch (e) {
    row = { ...base, status: "unread" as const, reason: "Solana did not answer; the key is exposed regardless.", balance: null, atRisk: 0n, error: String((e as Error)?.message ?? e) };
  }
  return {
    address,
    family: "solana",
    exposure: "exposed",
    reason: reason + " Program-derived addresses have no private key; this scanner does not tell them apart.",
    exposedOn: ["solana"],
    chains: [row],
    checkedAt: Date.now(),
  };
}
