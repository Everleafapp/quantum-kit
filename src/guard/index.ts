/**
 * guard: may funds be sent to this destination as a "safe place"?
 *
 * A Leaf Vault address can be computed on any chain, but it only belongs to someone on a chain where the
 * LeafVaultFactory (EVM) or the Leaf Vault program (Solana) is really deployed. Coins sent to a vault address on any
 * other chain sit at an address that no key and no contract can move. This module refuses those destinations with a
 * stable code, so planners, websites and agents can stop before building a transaction.
 *
 *   checkDestinationStatic({ family: "evm", chain: "ethereum", address })   // sync, no network: refuses NO_VAULT_FACTORY
 *   await checkDestination({ family: "evm", chain: "bsc", address })        // reads the chain: factory code, vault, nonce
 *
 * Levels: "ok" (allowed), "warn" (allowed, but say why), "refuse" (do not build the move). When the chain cannot be
 * read, the live check refuses (CHAIN_UNREAD): it never assumes a destination is fine.
 */
import { bytes32, type BytesLike } from "../bytes.js";
import { jsonRpc, type RpcOptions } from "../exposure/rpc.js";
import { EVM_CHAINS, STARKNET_RPCS, evmChain, type EvmChain } from "../exposure/chains.js";
import { isEvmAddress, isDelegated, hasPlainCode, IS_VAULT_SELECTOR } from "../exposure/evm.js";
import { isSolanaAddress } from "../exposure/solana.js";
import { isStarknetAddress, probeStarknetSigner, starknetAddress } from "../exposure/starknet.js";
import { LEAF_VAULT_FACTORY, LEAF_VAULT_IMPLEMENTATION, predictVaultAddress } from "../vault/address.js";

export type DestinationFamily = "evm" | "solana" | "starknet";

/**
 * What the destination is meant to be:
 * - leaf-vault: a Leaf Vault (EVM or Solana). The default for EVM and Solana.
 * - leaf-account: a Starknet leaf account. The default for Starknet.
 * - address: an ordinary address the user controls with a classical key (a fresh wallet). Allowed with a warning:
 *   it is not hash-based.
 */
export type DestinationKind = "leaf-vault" | "leaf-account" | "address";

export type GuardLevel = "ok" | "warn" | "refuse";

export type GuardCode =
  // allowed
  | "VAULT_CHAIN_OPEN"
  | "DEPLOYED_VAULT"
  | "PREDICTED_VAULT"
  | "LEAF_ACCOUNT"
  // allowed with a warning
  | "UNVERIFIED_VAULT_ADDRESS"
  | "UNDEPLOYED_ACCOUNT"
  | "PLAIN_ADDRESS"
  // refused
  | "BAD_ADDRESS"
  | "UNKNOWN_CHAIN"
  | "NO_VAULT_FACTORY"
  | "FACTORY_NOT_DEPLOYED"
  | "NO_VAULT_PROGRAM"
  | "NOT_A_LEAF_VAULT"
  | "PREDICTION_MISMATCH"
  | "DESTINATION_HAS_SENT"
  | "NOT_A_LEAF_ACCOUNT"
  | "WRONG_KIND"
  | "CHAIN_UNREAD";

export interface GuardResult {
  /** true for "ok" and "warn". */
  allowed: boolean;
  level: GuardLevel;
  code: GuardCode;
  family: DestinationFamily;
  chain: string;
  address: string;
  kind: DestinationKind;
  /** One or two plain sentences, safe to show to a user. */
  message: string;
}

export interface DestinationInput {
  family: DestinationFamily;
  /**
   * EVM: a kit chain id ("ethereum", "bsc", ...) or a numeric chain id. Solana: "solana" (mainnet), "solana-devnet",
   * "solana-testnet" or "solana-localnet". Starknet: "starknet".
   */
  chain: string | number;
  address: string;
  kind?: DestinationKind;
  /** EVM: the vault's first root and salt (its WOTS+ public seed), to prove an undeployed vault address. */
  firstRoot?: BytesLike;
  salt?: BytesLike;
}

/**
 * The Leaf Vault program id per Solana cluster, or null where it is not deployed. As of 2026-12-07 the program
 * (Everleafapp/leaf-vault-solana) is on no public cluster, so every Solana "Leaf Vault" destination is refused.
 */
export const LEAF_VAULT_SOLANA_PROGRAMS: Readonly<Record<string, string | null>> = {
  solana: null,
  "solana-devnet": null,
  "solana-testnet": null,
  "solana-localnet": null,
};

const DEFAULT_KIND: Record<DestinationFamily, DestinationKind> = { evm: "leaf-vault", solana: "leaf-vault", starknet: "leaf-account" };

/** The plain message for each code. `{chain}` is replaced with the chain's name. */
export const GUARD_MESSAGES: Readonly<Record<GuardCode, string>> = {
  VAULT_CHAIN_OPEN: "The Leaf Vault is deployed on {chain}.",
  DEPLOYED_VAULT: "A deployed Leaf Vault on {chain}.",
  PREDICTED_VAULT: "The vault address matches its first root and salt, and the Leaf Vault factory is deployed on {chain}: the first spend deploys it.",
  LEAF_ACCOUNT: "A deployed Starknet leaf account (hash-based signer).",
  UNVERIFIED_VAULT_ADDRESS:
    "The Leaf Vault factory is deployed on {chain}, but this address has no code yet, so it cannot be told apart from an ordinary new address. Check it is the vault address your own vault page shows, or pass its first root and salt.",
  UNDEPLOYED_ACCOUNT: "Not deployed yet on Starknet. Only send here if it is your own leaf account's address, and deploy it before you need to move funds out.",
  PLAIN_ADDRESS: "An ordinary address with a classical key, not a hash-based vault. Its key is exposed once it sends (on Solana, at once: the address is the key).",
  BAD_ADDRESS: "This is not a valid address for {chain}.",
  UNKNOWN_CHAIN: "Unknown chain: {chain}.",
  NO_VAULT_FACTORY:
    "There is no Leaf Vault factory on {chain}. A vault address there belongs to nobody: coins sent to it could not be moved again. Pick a chain where the factory is deployed.",
  FACTORY_NOT_DEPLOYED: "The Leaf Vault factory has no code on {chain} right now. Do not send a vault there.",
  NO_VAULT_PROGRAM:
    "The Leaf Vault program is not deployed on {chain}. A vault address there belongs to nobody: coins sent to it could not be moved again.",
  NOT_A_LEAF_VAULT: "This address on {chain} is a contract, but not a Leaf Vault.",
  PREDICTION_MISMATCH: "This address is not the vault address for the given first root and salt.",
  DESTINATION_HAS_SENT: "This address on {chain} has signed transactions (or an EIP-7702 delegation): it is an ordinary account with an exposed key, not a vault.",
  NOT_A_LEAF_ACCOUNT: "This Starknet account does not answer as a leaf account: its signer is not hash-based.",
  WRONG_KIND: "This kind of destination does not exist on {chain}.",
  CHAIN_UNREAD: "{chain} did not answer, so the destination could not be checked. Try again later; nothing was built.",
};

const LEVEL: Record<GuardCode, GuardLevel> = {
  VAULT_CHAIN_OPEN: "ok",
  DEPLOYED_VAULT: "ok",
  PREDICTED_VAULT: "ok",
  LEAF_ACCOUNT: "ok",
  UNVERIFIED_VAULT_ADDRESS: "warn",
  UNDEPLOYED_ACCOUNT: "warn",
  PLAIN_ADDRESS: "warn",
  BAD_ADDRESS: "refuse",
  UNKNOWN_CHAIN: "refuse",
  NO_VAULT_FACTORY: "refuse",
  FACTORY_NOT_DEPLOYED: "refuse",
  NO_VAULT_PROGRAM: "refuse",
  NOT_A_LEAF_VAULT: "refuse",
  PREDICTION_MISMATCH: "refuse",
  DESTINATION_HAS_SENT: "refuse",
  NOT_A_LEAF_ACCOUNT: "refuse",
  WRONG_KIND: "refuse",
  CHAIN_UNREAD: "refuse",
};

const SOLANA_NAMES: Record<string, string> = {
  solana: "Solana mainnet",
  "solana-devnet": "Solana devnet",
  "solana-testnet": "Solana testnet",
  "solana-localnet": "a local Solana validator",
};

function chainName(family: DestinationFamily, chain: string): string {
  if (family === "evm") return evmChain(chain)?.name ?? chain;
  if (family === "solana") return SOLANA_NAMES[chain] ?? chain;
  return "Starknet";
}

function result(i: { family: DestinationFamily; chain: string; address: string; kind: DestinationKind }, code: GuardCode): GuardResult {
  const level = LEVEL[code];
  return { allowed: level !== "refuse", level, code, ...i, message: GUARD_MESSAGES[code].replaceAll("{chain}", chainName(i.family, i.chain)) };
}

function norm(d: DestinationInput) {
  const kind = d.kind ?? DEFAULT_KIND[d.family];
  let chain = String(d.chain).trim();
  if (d.family === "evm") chain = evmChain(chain)?.id ?? chain;
  if (d.family === "solana" && (chain === "mainnet" || chain === "mainnet-beta" || chain === "solana-mainnet")) chain = "solana";
  if (d.family === "solana" && /^(devnet|testnet|localnet)$/.test(chain)) chain = "solana-" + chain;
  return { family: d.family, chain, address: d.address.trim(), kind };
}

/** Chains where a Leaf Vault destination can be accepted, from the kit's own deployment list (no network). */
export function vaultChains(): { evm: string[]; solana: string[] } {
  return {
    evm: EVM_CHAINS.filter((c) => c.leafVault).map((c) => c.id),
    solana: Object.entries(LEAF_VAULT_SOLANA_PROGRAMS)
      .filter(([, p]) => p)
      .map(([c]) => c),
  };
}

/**
 * The check that needs no network: address format, a known chain, and a factory or program listed for it. Every
 * planner should run this before anything else; the live check adds what only the chain can tell.
 */
export function checkDestinationStatic(d: DestinationInput, o: { solanaPrograms?: Readonly<Record<string, string | null>> } = {}): GuardResult {
  const i = norm(d);
  const r = (code: GuardCode) => result(i, code);
  if (i.family === "evm") {
    const c = evmChain(i.chain);
    if (!c) return r("UNKNOWN_CHAIN");
    if (!isEvmAddress(i.address)) return r("BAD_ADDRESS");
    if (i.kind === "address") return r("PLAIN_ADDRESS");
    if (i.kind !== "leaf-vault") return r("WRONG_KIND");
    return r(c.leafVault ? "VAULT_CHAIN_OPEN" : "NO_VAULT_FACTORY");
  }
  if (i.family === "solana") {
    const programs = o.solanaPrograms ?? LEAF_VAULT_SOLANA_PROGRAMS;
    if (!(i.chain in programs)) return r("UNKNOWN_CHAIN");
    if (!isSolanaAddress(i.address)) return r("BAD_ADDRESS");
    if (i.kind === "address") return r("PLAIN_ADDRESS");
    if (i.kind !== "leaf-vault") return r("WRONG_KIND");
    return r(programs[i.chain] ? "VAULT_CHAIN_OPEN" : "NO_VAULT_PROGRAM");
  }
  if (i.family === "starknet") {
    if (i.chain !== "starknet") return r("UNKNOWN_CHAIN");
    if (!isStarknetAddress(i.address)) return r("BAD_ADDRESS");
    if (i.kind === "address") return r("PLAIN_ADDRESS");
    if (i.kind !== "leaf-account") return r("WRONG_KIND");
    return r("VAULT_CHAIN_OPEN");
  }
  return result({ ...i, family: "evm" }, "UNKNOWN_CHAIN");
}

export interface GuardOptions extends RpcOptions {
  /** Replace a chain's RPC list: { bsc: ["https://my-node"], solana: [...], starknet: [...] }. */
  rpcs?: Record<string, readonly string[]>;
  /** Override the Solana program map (for a local validator or a test deployment). */
  solanaPrograms?: Readonly<Record<string, string | null>>;
  /** Override the factory and implementation (a fork or a test deployment). */
  factory?: string;
  implementation?: string;
}

const SOLANA_DEFAULT_RPC: Record<string, string> = {
  solana: "https://api.mainnet-beta.solana.com",
  "solana-devnet": "https://api.devnet.solana.com",
  "solana-testnet": "https://api.testnet.solana.com",
  "solana-localnet": "http://127.0.0.1:8899",
};

/**
 * Is the Leaf Vault really there on this EVM chain? Reads the factory's and the implementation's code. Refuses on a
 * chain without the factory in the kit's list, on a chain where the code is missing, and when the chain is not read.
 */
export async function isVaultUsableOn(chain: string | number, o: GuardOptions = {}): Promise<GuardResult> {
  const c = evmChain(chain);
  const zero = "0x" + "00".repeat(20);
  if (!c) return result({ family: "evm", chain: String(chain), address: zero, kind: "leaf-vault" }, "UNKNOWN_CHAIN");
  return evmFactoryCheck(c, { family: "evm", chain: c.id, address: zero, kind: "leaf-vault" }, o);
}

async function evmFactoryCheck(c: EvmChain, i: ReturnType<typeof norm>, o: GuardOptions): Promise<GuardResult> {
  if (!c.leafVault) return result(i, "NO_VAULT_FACTORY");
  const urls = o.rpcs?.[c.id] ?? c.rpcs;
  try {
    const [f, impl] = await Promise.all([
      jsonRpc<string>(urls, "eth_getCode", [o.factory ?? LEAF_VAULT_FACTORY, "latest"], o),
      jsonRpc<string>(urls, "eth_getCode", [o.implementation ?? LEAF_VAULT_IMPLEMENTATION, "latest"], o),
    ]);
    if (!hasPlainCode(f ?? "0x") || !hasPlainCode(impl ?? "0x")) return result(i, "FACTORY_NOT_DEPLOYED");
  } catch {
    return result(i, "CHAIN_UNREAD");
  }
  return result(i, "VAULT_CHAIN_OPEN");
}

/**
 * The full check, reading the chain. EVM: the factory and implementation have code; a destination with code must be a
 * vault the factory deployed; a destination without code must not have sent anything, and if the first root and salt
 * are given it must be their predicted address. Starknet: a deployed destination must answer as a leaf account.
 * Solana: the program must be deployed (executable) on that cluster.
 */
export async function checkDestination(d: DestinationInput, o: GuardOptions = {}): Promise<GuardResult> {
  const s = checkDestinationStatic(d, o);
  if (s.level === "refuse" || s.code === "PLAIN_ADDRESS") return s;
  const i = norm(d);
  const r = (code: GuardCode) => result(i, code);

  if (i.family === "evm") {
    const c = evmChain(i.chain)!;
    const f = await evmFactoryCheck(c, i, o);
    if (f.level === "refuse") return f;
    const urls = o.rpcs?.[c.id] ?? c.rpcs;
    try {
      const [code, nonce] = await Promise.all([
        jsonRpc<string>(urls, "eth_getCode", [i.address, "latest"], o),
        jsonRpc<string>(urls, "eth_getTransactionCount", [i.address, "latest"], o),
      ]);
      if (isDelegated(code ?? "0x")) return r("DESTINATION_HAS_SENT");
      if (hasPlainCode(code ?? "0x")) {
        const data = IS_VAULT_SELECTOR + i.address.slice(2).toLowerCase().padStart(64, "0");
        const v = await jsonRpc<string>(urls, "eth_call", [{ to: o.factory ?? LEAF_VAULT_FACTORY, data }, "latest"], o);
        return r(/^0x0*1$/.test(v ?? "") ? "DEPLOYED_VAULT" : "NOT_A_LEAF_VAULT");
      }
      if (BigInt(nonce) > 0n) return r("DESTINATION_HAS_SENT");
    } catch {
      return r("CHAIN_UNREAD");
    }
    if (d.firstRoot !== undefined && d.salt !== undefined) {
      const p = predictVaultAddress(bytes32(d.firstRoot), bytes32(d.salt), o.factory, o.implementation);
      return r(p.toLowerCase() === i.address.toLowerCase() ? "PREDICTED_VAULT" : "PREDICTION_MISMATCH");
    }
    return r("UNVERIFIED_VAULT_ADDRESS");
  }

  if (i.family === "solana") {
    const programs = o.solanaPrograms ?? LEAF_VAULT_SOLANA_PROGRAMS;
    const program = programs[i.chain]!;
    const urls = o.rpcs?.[i.chain] ?? [SOLANA_DEFAULT_RPC[i.chain] ?? SOLANA_DEFAULT_RPC.solana];
    try {
      const a = await jsonRpc<{ value: { executable: boolean } | null }>(urls, "getAccountInfo", [program, { encoding: "base64", commitment: "confirmed" }], o);
      if (!a?.value?.executable) return r("NO_VAULT_PROGRAM");
    } catch {
      return r("CHAIN_UNREAD");
    }
    return r("UNVERIFIED_VAULT_ADDRESS");
  }

  // starknet
  const urls = o.rpcs?.starknet ?? STARKNET_RPCS;
  const a = starknetAddress(i.address);
  try {
    const deployed = await jsonRpc<string>(urls, "starknet_getClassHashAt", ["latest", a], o).then(
      () => true,
      (e) => {
        if (/not found/i.test(String((e as Error)?.message))) return false;
        throw e;
      },
    );
    if (!deployed) return r("UNDEPLOYED_ACCOUNT");
    const signer = await probeStarknetSigner(urls, a, o);
    return r(signer.kind === "leaf" ? "LEAF_ACCOUNT" : "NOT_A_LEAF_ACCOUNT");
  } catch {
    return r("CHAIN_UNREAD");
  }
}
