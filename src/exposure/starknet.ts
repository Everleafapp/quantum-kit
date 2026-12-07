/**
 * Starknet exposure. Every Starknet account is a contract, and its signature check is the account's own code:
 *
 * - Not deployed: the address is a hash of the account's class and constructor arguments, so a key it commits to
 *   is not on-chain yet. Funds can sit at such an address; the key appears when the account is deployed.
 * - A classical account (STARK curve, as OpenZeppelin, Argent and Braavos use by default) stores its public key and
 *   shows it in the deployment: exposed once deployed. An account whose owner is an Ethereum address (secp256k1)
 *   shows its key with its first signature: exposed once it has sent a transaction.
 * - A leaf account (Everleafapp/leaf-account-starknet) has no elliptic-curve key: hash-based one-time keys.
 *
 * The scanner reads the class, the nonce, the account's own getters and the STRK and ETH balances. All reads are
 * `starknet_call`s on public RPCs; nothing is signed or sent.
 */
import { keccak_256 } from "@noble/hashes/sha3.js";
import { utf8 } from "../bytes.js";
import { RpcError, type FetchLike, type RpcOptions } from "./rpc.js";
import { STARKNET_RPCS, STARKNET_TOKENS } from "./chains.js";
import type { ChainExposure, ExposureReport, ExposureStatus } from "./types.js";

const P = 2n ** 251n + 17n * 2n ** 192n + 1n;

/** A Starknet address: 0x and 41 to 64 hex digits, below the field prime (shorter hex is read as EVM). */
export function isStarknetAddress(a: string): boolean {
  if (!/^0x[0-9a-fA-F]{41,64}$/.test(a)) return false;
  return BigInt(a) < P;
}

/** Normalise to 0x + 64 hex digits. */
export function starknetAddress(a: string): string {
  if (!isStarknetAddress(a)) throw new Error("not a Starknet address");
  return "0x" + BigInt(a).toString(16).padStart(64, "0");
}

/** The entry point selector: starknet_keccak(name), keccak256 truncated to 250 bits. */
export function starknetSelector(name: string): string {
  let v = 0n;
  for (const b of keccak_256(utf8(name))) v = (v << 8n) + BigInt(b);
  return "0x" + (v & ((1n << 250n) - 1n)).toString(16);
}

type Answer<T> = { result: T } | { error: { code?: number; message?: string } };

/**
 * One JSON-RPC call. A JSON-RPC error is an answer (for example "contract not found") and is returned; only
 * transport failures move on to the next URL.
 */
async function snRpc<T>(urls: readonly string[], method: string, params: unknown[], o: RpcOptions): Promise<Answer<T>> {
  const f = o.fetch ?? (globalThis.fetch as unknown as FetchLike | undefined);
  if (!f) throw new RpcError("no fetch available: pass one in the options");
  let last = "";
  for (const url of urls) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), o.timeoutMs ?? 10_000);
    try {
      const r = await f(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: ac.signal,
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as { result?: T; error?: { code?: number; message?: string } };
      if (j && typeof j === "object" && j.error) return { error: j.error };
      if (j && typeof j === "object" && "result" in j) return { result: j.result as T };
      throw new Error("malformed RPC answer");
    } catch (e) {
      last = (e as Error)?.name === "AbortError" ? "timed out" : String((e as Error)?.message ?? e);
    } finally {
      clearTimeout(t);
    }
  }
  throw new RpcError(`${method} failed on every Starknet RPC (last: ${last})`);
}

const call = (urls: readonly string[], address: string, fn: string, calldata: string[], o: RpcOptions) =>
  snRpc<string[]>(urls, "starknet_call", [{ contract_address: address, entry_point_selector: starknetSelector(fn), calldata }, "latest"], o);

const ok = <T>(a: Answer<T>): T | undefined => ("result" in a ? a.result : undefined);

export type StarknetSigner =
  | { kind: "leaf"; root: string; height: number; epoch: number; nextLeaf: number }
  | { kind: "stark"; publicKey: string; via: string }
  | { kind: "eth-address"; owner: string }
  | { kind: "guid"; guid: string }
  | { kind: "safe-class"; classHash: string }
  | { kind: "unknown" };

/** Ask the account who signs for it. Leaf account first, then the common classical getters. */
export async function probeStarknetSigner(urls: readonly string[], address: string, o: RpcOptions = {}): Promise<StarknetSigner> {
  const info = ok(await call(urls, address, "signer_info", [], o));
  if (info && info.length === 6 && BigInt(info[0]) !== 0n) {
    return { kind: "leaf", root: info[0], height: Number(BigInt(info[2])), epoch: Number(BigInt(info[3])), nextLeaf: Number(BigInt(info[4])) };
  }
  for (const fn of ["get_public_key", "getPublicKey"]) {
    const r = ok(await call(urls, address, fn, [], o));
    if (r && r.length >= 1 && BigInt(r[0]) !== 0n) return { kind: "stark", publicKey: r[0], via: fn };
  }
  const signers = ok(await call(urls, address, "get_signers", [], o));
  if (signers && signers.length >= 2 && BigInt(signers[0]) > 0n && BigInt(signers[1]) !== 0n) return { kind: "stark", publicKey: signers[1], via: "get_signers" };
  const owner = ok(await call(urls, address, "get_owner", [], o));
  if (owner && owner.length >= 1 && BigInt(owner[0]) !== 0n) {
    const v = BigInt(owner[0]);
    return v < 1n << 160n ? { kind: "eth-address", owner: owner[0] } : { kind: "stark", publicKey: owner[0], via: "get_owner" };
  }
  const guid = ok(await call(urls, address, "get_owner_guid", [], o));
  if (guid && guid.length >= 1 && BigInt(guid[0]) !== 0n) return { kind: "guid", guid: guid[0] };
  return { kind: "unknown" };
}

export interface StarknetScanOptions extends RpcOptions {
  rpcs?: readonly string[];
  /** Class hashes of accounts with hash-based signers that do not answer `signer_info` (counted as vaults). */
  safeClassHashes?: readonly string[];
}

async function balanceOf(urls: readonly string[], token: string, address: string, o: RpcOptions): Promise<bigint | null> {
  const r = ok(await call(urls, token, "balance_of", [address], o));
  if (!r || r.length < 2) return null;
  return BigInt(r[0]) + (BigInt(r[1]) << 128n);
}

export async function scanStarknet(address: string, o: StarknetScanOptions = {}): Promise<ExposureReport> {
  const a = starknetAddress(address);
  const urls = o.rpcs ?? STARKNET_RPCS;
  const checkedAt = Date.now();
  const unread = (e: unknown): ExposureReport => ({
    address: a,
    family: "starknet",
    exposure: "unknown",
    reason: "Starknet did not answer.",
    exposedOn: [],
    chains: STARKNET_TOKENS.map((t) => ({ chain: t.chain, name: t.name, status: "unread" as const, reason: "not read", balance: null, symbol: t.symbol, decimals: t.decimals, atRisk: 0n, error: String((e as Error)?.message ?? e) })),
    checkedAt,
  });

  let classHash: string | null;
  let nonce = 0;
  let signer: StarknetSigner = { kind: "unknown" };
  const balances: (bigint | null)[] = [];
  try {
    const ch = await snRpc<string>(urls, "starknet_getClassHashAt", ["latest", a], o);
    classHash = "result" in ch ? ch.result : null;
    if ("error" in ch && ch.error.code !== 20 && !/not found/i.test(ch.error.message ?? "")) throw new RpcError(ch.error.message ?? "RPC error");
    if (classHash) {
      const n = await snRpc<string>(urls, "starknet_getNonce", ["latest", a], o);
      nonce = "result" in n ? Number(BigInt(n.result)) : 0;
      const safe = (o.safeClassHashes ?? []).some((h) => BigInt(h) === BigInt(classHash!));
      signer = safe ? { kind: "safe-class", classHash: classHash! } : await probeStarknetSigner(urls, a, o);
    }
    for (const t of STARKNET_TOKENS) balances.push(await balanceOf(urls, t.address, a, o));
  } catch (e) {
    return unread(e);
  }

  const held = balances.some((b) => b !== null && b > 0n);
  let status: ExposureStatus;
  let reason: string;
  const sent = nonce === 1 ? "1 transaction" : `${nonce} transactions`;
  if (!classHash) {
    status = held ? "hidden" : "empty";
    reason = "Not deployed: only a hash of the account's key and settings is on-chain. Deploying the account shows its key, unless it is a hash-based account.";
  } else if (signer.kind === "safe-class") {
    status = "vault";
    reason = "A hash-based account (its class is in the given list of safe class hashes).";
  } else if (signer.kind === "leaf") {
    status = "vault";
    reason = `A leaf account: hash-based one-time keys (WOTS+ over Poseidon), tree epoch ${signer.epoch}, ${signer.nextLeaf} transaction leaves used. No elliptic-curve key.`;
  } else if (signer.kind === "stark") {
    status = "exposed";
    reason = `Deployed account with a STARK-curve public key readable on-chain (${signer.via}); it has sent ${sent}.`;
  } else if (signer.kind === "eth-address") {
    status = nonce > 0 ? "exposed" : "hidden";
    reason =
      nonce > 0
        ? `The owner is an Ethereum address (secp256k1); its public key was shown by the account's ${sent}.`
        : "The owner is an Ethereum address (secp256k1); its key stays hidden until the account signs.";
  } else if (signer.kind === "guid") {
    status = nonce > 0 ? "exposed" : "hidden";
    reason =
      nonce > 0
        ? `An account with a non-default signer (owner GUID only); its ${sent} carried that signer's public key.`
        : "An account with a non-default signer (owner GUID only) that has not signed yet.";
  } else {
    status = "contract";
    reason = `Deployed contract whose signer this scanner cannot read (class ${classHash}). Most Starknet accounts use a STARK-curve key, which is public once deployed; it has sent ${sent}.`;
  }

  const chains: ChainExposure[] = STARKNET_TOKENS.map((t, i) => {
    const bal = balances[i];
    const s: ExposureStatus = bal === null ? "unread" : bal === 0n && status === "empty" ? "empty" : status;
    return { chain: t.chain, name: t.name, status: s, reason: bal === null ? "balance not read" : reason, balance: bal, symbol: t.symbol, decimals: t.decimals, atRisk: status === "exposed" && bal ? bal : 0n, nonce };
  });
  return {
    address: a,
    family: "starknet",
    exposure: status === "empty" ? "hidden" : status,
    reason,
    exposedOn: status === "exposed" ? ["starknet"] : [],
    chains,
    checkedAt,
  };
}
