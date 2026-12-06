/**
 * Relaying. Every EVM transaction needs a gas-paying sender with an ordinary key, so a vault's signed batch is handed
 * to a relayer, which submits it and is repaid by the vault in the native coin, never more than the signed
 * maxRelayFee. Anyone can relay (including you: send encodeExecute(...) from any account); a relayer can only submit
 * exactly what was signed, or not submit it. Nothing secret is ever sent: a signature is public once used.
 *
 * Everleaf runs one public relayer:
 *   POST https://everleaf-app.xyz/api/relay/:chain   body: RelayRequest   answer: { txHash }
 *   GET  https://everleaf-app.xyz/api/vault/config   which chains are live
 */
import { bytesToHex, concat, hexToBytes, type BytesLike, type Hex } from "../bytes.js";
import { HEIGHT, LEN } from "../wots/params.js";
import type { FetchLike } from "../exposure/rpc.js";
import type { SignedExecute } from "./signer.js";

export const DEFAULT_RELAY_URL = "https://everleaf-app.xyz";
/** The relayer refuses more calls than this in one batch. */
export const RELAY_MAX_CALLS = 16;

/** Relay chain names by EVM chain id (the :chain path segment). */
export const RELAY_CHAINS: Readonly<Record<number, string>> = {
  99901: "elysium",
  56: "bsc",
  999: "hyperevm",
  8453: "base",
  4663: "robinhood",
  42161: "arbitrum",
  43114: "avalanche",
  5042: "arc",
  143: "monad",
  196: "xlayer",
  988: "stable",
  4326: "megaeth",
};

/** POST /api/relay/:chain body. */
export interface RelayRequest {
  vault: Hex;
  /** The 67 chain values concatenated: 2,144 bytes, hex. */
  sig: Hex;
  leafIndex: number;
  /** 12 hashes, bottom first. */
  authPath: Hex[];
  /** value: decimal string in wei. */
  calls: { to: Hex; value: string; data: Hex }[];
  /** Decimal string in wei of the native coin. */
  maxRelayFee: string;
  /** Unix seconds. */
  deadline: number;
  /** First spend of a vault that is not deployed yet: its first root and salt (public seed). */
  deployRoot?: Hex;
  salt?: Hex;
}

export interface RelayAnswer {
  txHash: Hex;
}

/** Shape a signed batch for the relayer. Pass `deploy` for the first spend of a counterfactual vault. */
export function toRelayRequest(s: SignedExecute, deploy?: { firstRoot: BytesLike; salt: BytesLike }): RelayRequest {
  if (s.sig.length !== LEN || s.authPath.length !== HEIGHT) throw new Error("malformed signed batch");
  if (!s.calls.length || s.calls.length > RELAY_MAX_CALLS) throw new Error(`a relayed batch has 1 to ${RELAY_MAX_CALLS} calls`);
  return {
    vault: s.vault,
    sig: bytesToHex(concat(...s.sig.map((w) => hexToBytes(w)))),
    leafIndex: s.leafIndex,
    authPath: s.authPath,
    calls: s.calls.map((c) => ({ to: c.target as Hex, value: BigInt(c.value ?? 0).toString(), data: bytesToHex(hexToBytes(c.data ?? "0x")) })),
    maxRelayFee: s.maxRelayFee.toString(),
    deadline: s.deadline,
    ...(deploy ? { deployRoot: bytesToHex(hexToBytes(deploy.firstRoot)), salt: bytesToHex(hexToBytes(deploy.salt)) } : {}),
  };
}

export class RelayError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
    this.name = "RelayError";
  }
}

/** Submit a batch to a relayer. The relayer simulates first and refuses if the fee does not cover the gas. */
export async function submitRelay(chainId: number, body: RelayRequest, o: { baseUrl?: string; fetch?: FetchLike; timeoutMs?: number } = {}): Promise<RelayAnswer> {
  const chain = RELAY_CHAINS[chainId];
  if (!chain) throw new RelayError(`no Leaf Vault relay for chain ${chainId}`);
  const base = (o.baseUrl ?? DEFAULT_RELAY_URL).replace(/\/+$/, "");
  if (!/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new RelayError("the relay URL must use https");
  const f = o.fetch ?? (globalThis.fetch as unknown as FetchLike);
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), o.timeoutMs ?? 30_000);
  try {
    const r = await f(`${base}/api/relay/${chain}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body), signal: ac.signal });
    const j = (await r.json().catch(() => null)) as { txHash?: string; error?: { message?: string }; message?: string } | null;
    if (!r.ok) throw new RelayError(String(j?.error?.message ?? j?.message ?? `the relay answered ${r.status}`).slice(0, 200), r.status);
    if (!j || !/^0x[0-9a-fA-F]{64}$/.test(String(j.txHash))) throw new RelayError("the relay did not return a transaction hash");
    return { txHash: j.txHash as Hex };
  } finally {
    clearTimeout(t);
  }
}
