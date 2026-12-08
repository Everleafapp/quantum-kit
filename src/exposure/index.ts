/**
 * exposure: is a wallet's public key already on-chain, and how much sits under it?
 *
 *   const report = await scan("0x...");              // every EVM chain
 *   const report = await scan("bc1p...");            // Bitcoin
 *   const report = await scan("So1...");             // Solana
 *   const report = await scan("0x04a1...");          // Starknet (41 to 64 hex digits)
 *
 * Only public data is read, from public endpoints by default; nothing is sent anywhere else.
 */
import { isEvmAddress, scanEvm, type EvmScanOptions } from "./evm.js";
import { isSolanaAddress, scanSolana } from "./solana.js";
import { isBitcoinAddress } from "./bitcoin-address.js";
import { scanBitcoin } from "./bitcoin.js";
import { isStarknetAddress, scanStarknet } from "./starknet.js";
import type { ExposureReport, Family } from "./types.js";

export * from "./types.js";
export { jsonRpc, getJson, RpcError, type FetchLike, type RpcOptions } from "./rpc.js";
export { EVM_CHAINS, SOLANA_RPCS, BITCOIN_APIS, STARKNET_RPCS, STARKNET_TOKENS, evmChain, formatUnits, type EvmChain } from "./chains.js";
export { scanStarknet, probeStarknetSigner, isStarknetAddress, starknetAddress, starknetSelector, type StarknetScanOptions, type StarknetSigner } from "./starknet.js";
export { scanEvm, probeEvm, isEvmAddress, isDelegated, hasPlainCode, delegationTarget, EXPOSURE_EXPLANATIONS, LEAF_VAULT_FACTORY, type EvmScanOptions, type EvmProbe } from "./evm.js";
export { scanSolana, isSolanaAddress, type SolanaScanOptions } from "./solana.js";
export {
  scanSolanaTokens,
  parseMint,
  parseTokenAccount,
  tokenWarnings,
  transferFeeFor,
  newAccountSize,
  tokenProgramName,
  tokenProgramId,
  TOKEN_PROGRAM,
  TOKEN_2022_PROGRAM,
  ASSOCIATED_TOKEN_PROGRAM,
  NATIVE_MINT,
  EXTENSION_NAMES,
  type SolanaTokenHolding,
  type SolanaTokenScanOptions,
  type MintInfo,
  type TokenAccountInfo,
  type TokenAccountState,
  type TokenProgramName,
  type TokenWarning,
  type TokenWarningCode,
  type TransferFee,
} from "./solana-tokens.js";
export { scanBitcoin, bitcoinVerdict, type BitcoinScanOptions } from "./bitcoin.js";
export { parseBitcoinAddress, isBitcoinAddress, scriptHash, type BitcoinAddress, type BitcoinAddressType } from "./bitcoin-address.js";

export interface ScanOptions extends EvmScanOptions {
  /** Solana RPC URLs. */
  solanaRpcs?: readonly string[];
  /** Solana: also read SPL Token and Token-2022 accounts (default true). */
  solanaTokens?: boolean;
  /** Esplora API base URLs. */
  bitcoinApis?: readonly string[];
  /** Starknet RPC URLs. */
  starknetRpcs?: readonly string[];
}

/** Which family an address belongs to, or null. EVM first, then Starknet, Bitcoin (checksummed), Solana. */
export function detectFamily(address: string): Family | null {
  const a = address.trim();
  if (isEvmAddress(a)) return "evm";
  if (isStarknetAddress(a)) return "starknet";
  if (isBitcoinAddress(a)) return "bitcoin";
  if (isSolanaAddress(a)) return "solana";
  return null;
}

/** Scan any supported address. Throws on an address the kit does not recognise. */
export async function scan(address: string, o: ScanOptions = {}): Promise<ExposureReport> {
  const a = address.trim();
  switch (detectFamily(a)) {
    case "evm":
      return scanEvm(a, o);
    case "bitcoin":
      return scanBitcoin(a, { ...o, apis: o.bitcoinApis });
    case "solana":
      return scanSolana(a, { ...o, rpcs: o.solanaRpcs, tokens: o.solanaTokens });
    case "starknet":
      return scanStarknet(a, { ...o, rpcs: o.starknetRpcs });
    default:
      throw new Error("Not an EVM, Starknet, Solana or Bitcoin address (or a raw Bitcoin public key).");
  }
}

/** Bigints as decimal strings, for JSON output. */
export function reportToJson(r: ExposureReport): unknown {
  return JSON.parse(JSON.stringify(r, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}
