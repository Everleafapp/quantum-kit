/**
 * Bitcoin exposure, read from an Esplora-compatible API (mempool.space and blockstream.info by default, no key).
 *
 * p2pk and p2tr outputs show their key as soon as they are funded. The hash-based types (p2pkh, p2wpkh, p2sh, p2wsh)
 * show it once the address has spent at least once; whatever is still held there after that is under a public key.
 */
import { getJson, type RpcOptions } from "./rpc.js";
import { BITCOIN_APIS } from "./chains.js";
import { parseBitcoinAddress, scriptHash, type BitcoinAddress } from "./bitcoin-address.js";
import type { ChainExposure, ExposureReport } from "./types.js";

interface Stats {
  funded_txo_count: number;
  funded_txo_sum: number;
  spent_txo_count: number;
  spent_txo_sum: number;
  tx_count: number;
}
interface EsploraAddress {
  chain_stats: Stats;
  mempool_stats: Stats;
}

export interface BitcoinScanOptions extends RpcOptions {
  /** Esplora base URLs (default mempool.space, then blockstream.info). */
  apis?: readonly string[];
}

const KEY_TYPES: Record<string, string> = {
  p2pk: "pays to a raw public key",
  p2tr: "is a Taproot address, which contains its output key",
  p2pkh: "pays to a key hash",
  p2wpkh: "pays to a key hash (SegWit)",
  p2sh: "pays to a script hash",
  p2wsh: "pays to a script hash (SegWit)",
};

export function bitcoinVerdict(a: BitcoinAddress, spent: number, balance: bigint): Pick<ChainExposure, "status" | "reason" | "atRisk"> {
  const what = `This ${KEY_TYPES[a.type]}`;
  if (a.alwaysExposed) {
    if (balance === 0n && spent === 0) return { status: "empty", atRisk: 0n, reason: `${what}: anything sent to it is under an exposed key. Nothing held now.` };
    return { status: "exposed", atRisk: balance, reason: `${what}: the key is visible on-chain from the moment it is funded.` };
  }
  const script = a.type === "p2sh" || a.type === "p2wsh";
  if (spent > 0) {
    return {
      status: "exposed",
      atRisk: balance,
      reason: `${what} and has spent before, which revealed ${script ? "its script and the keys in it" : "its public key"}. Coins still here sit under it.`,
    };
  }
  if (balance === 0n) return { status: "empty", atRisk: 0n, reason: `${what}; nothing held and nothing spent.` };
  return { status: "hidden", atRisk: 0n, reason: `${what} and has never spent: only a hash is visible. Spend everything at once to a fresh address when you move.` };
}

export async function scanBitcoin(address: string, o: BitcoinScanOptions = {}): Promise<ExposureReport> {
  const a = parseBitcoinAddress(address);
  if (!a) throw new Error("not a Bitcoin address or public key");
  const apis = o.apis ?? BITCOIN_APIS;
  const base = { chain: "bitcoin", name: a.network === "mainnet" ? "Bitcoin" : "Bitcoin testnet", symbol: "BTC", decimals: 8, addressType: a.type };
  let row: ChainExposure;
  try {
    const path = a.type === "p2pk" ? `/scripthash/${scriptHash(a.script)}` : `/address/${address.trim()}`;
    const j = await getJson<EsploraAddress>(apis, path, o);
    const c = j.chain_stats;
    const m = j.mempool_stats;
    const balance = BigInt(c.funded_txo_sum) - BigInt(c.spent_txo_sum) + BigInt(m.funded_txo_sum) - BigInt(m.spent_txo_sum);
    const spent = c.spent_txo_count + m.spent_txo_count;
    row = { ...base, balance, ...bitcoinVerdict(a, spent, balance) };
  } catch (e) {
    row = {
      ...base,
      status: "unread",
      balance: null,
      atRisk: 0n,
      reason: a.alwaysExposed ? "The API did not answer; this address type is exposed regardless." : "The API did not answer.",
      error: String((e as Error)?.message ?? e),
    };
  }
  // p2pk and p2tr carry the key in the output itself, so the address is exposed even before it is read or funded.
  const exposure = a.alwaysExposed || row.status === "exposed" ? "exposed" : row.status === "unread" ? "unknown" : "hidden";
  const reason = exposure === "unknown" ? "The Bitcoin API did not answer." : row.status === "unread" || row.status === "empty" ? row.reason : exposure === "exposed" ? row.reason : "The public key has not been revealed yet.";
  return { address: address.trim(), family: "bitcoin", exposure, reason, exposedOn: exposure === "exposed" ? ["bitcoin"] : [], chains: [row], checkedAt: Date.now() };
}
