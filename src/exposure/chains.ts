/**
 * The chains the scanner reads by default, with public keyless endpoints. Every list can be replaced: pass your own
 * URLs in the scan options (for example a private node), or set QK_RPC_<ID> for the CLI.
 *
 * `leafVault` marks the EVM chains where the LeafVaultFactory is deployed (one address on all of them).
 */

export interface EvmChain {
  id: string;
  name: string;
  chainId: number;
  /** Native coin symbol and decimals (the gas coin's 18-decimal representation on Arc and Stable). */
  symbol: string;
  decimals: number;
  rpcs: string[];
  leafVault: boolean;
}

export const EVM_CHAINS: readonly EvmChain[] = [
  { id: "ethereum", name: "Ethereum", chainId: 1, symbol: "ETH", decimals: 18, rpcs: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"], leafVault: false },
  { id: "elysium", name: "Elysium", chainId: 99901, symbol: "HYPE", decimals: 18, rpcs: ["https://rpc.elysium.kinetiq.xyz", "https://elysium-rpc.publicnode.com"], leafVault: true },
  { id: "bsc", name: "BNB Chain", chainId: 56, symbol: "BNB", decimals: 18, rpcs: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org"], leafVault: true },
  { id: "base", name: "Base", chainId: 8453, symbol: "ETH", decimals: 18, rpcs: ["https://mainnet.base.org", "https://base-rpc.publicnode.com"], leafVault: true },
  { id: "arbitrum", name: "Arbitrum One", chainId: 42161, symbol: "ETH", decimals: 18, rpcs: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"], leafVault: true },
  { id: "avalanche", name: "Avalanche C-Chain", chainId: 43114, symbol: "AVAX", decimals: 18, rpcs: ["https://api.avax.network/ext/bc/C/rpc", "https://avalanche-c-chain-rpc.publicnode.com"], leafVault: true },
  { id: "hyperevm", name: "HyperEVM", chainId: 999, symbol: "HYPE", decimals: 18, rpcs: ["https://rpc.hyperliquid.xyz/evm", "https://hyperliquid-rpc.publicnode.com"], leafVault: true },
  { id: "robinhood", name: "Robinhood Chain", chainId: 4663, symbol: "ETH", decimals: 18, rpcs: ["https://rpc.mainnet.chain.robinhood.com", "https://robinhood.drpc.org"], leafVault: true },
  { id: "megaeth", name: "MegaETH", chainId: 4326, symbol: "ETH", decimals: 18, rpcs: ["https://mainnet.megaeth.com/rpc", "https://megaeth.drpc.org"], leafVault: true },
  { id: "arc", name: "Arc", chainId: 5042, symbol: "USDC", decimals: 18, rpcs: ["https://rpc.mainnet.arc.io", "https://arc-rpc.publicnode.com"], leafVault: true },
  { id: "monad", name: "Monad", chainId: 143, symbol: "MON", decimals: 18, rpcs: ["https://rpc.monad.xyz", "https://rpc3.monad.xyz"], leafVault: true },
  { id: "xlayer", name: "X Layer", chainId: 196, symbol: "OKB", decimals: 18, rpcs: ["https://rpc.xlayer.tech", "https://xlayerrpc.okx.com"], leafVault: true },
  { id: "stable", name: "Stable", chainId: 988, symbol: "USDT0", decimals: 18, rpcs: ["https://rpc.stable.xyz", "https://stable.drpc.org"], leafVault: true },
];

export const SOLANA_RPCS: readonly string[] = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"];

/** Esplora-compatible REST APIs. */
export const BITCOIN_APIS: readonly string[] = ["https://mempool.space/api", "https://blockstream.info/api"];

export function evmChain(idOrChainId: string | number): EvmChain | undefined {
  return EVM_CHAINS.find((c) => c.id === idOrChainId || c.chainId === Number(idOrChainId));
}

/** Format a raw integer amount with its decimals, without floating point ("1.5", "0", "0.000001"). */
export function formatUnits(raw: bigint, decimals: number): string {
  const neg = raw < 0n;
  const v = neg ? -raw : raw;
  const base = 10n ** BigInt(decimals);
  const whole = v / base;
  const frac = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return (neg ? "-" : "") + whole.toString() + (frac ? "." + frac : "");
}
