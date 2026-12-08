/**
 * What the scanner reports.
 *
 * - exposed: the public key is visible on-chain. A large enough quantum computer could, in principle, derive the
 *   private key from it ("harvest now, decrypt later": the key is already recorded, the attack can come later).
 * - hidden: only a hash of the key is visible; it becomes exposed the first time the wallet signs a transaction.
 * - contract: code, not a key; as safe as whoever controls it.
 * - vault: a Leaf Vault or a Starknet leaf account, controlled by hash-based one-time keys.
 * - empty: nothing held and nothing sent here.
 * - unread: the chain did not answer.
 */
export type ExposureStatus = "exposed" | "hidden" | "contract" | "vault" | "empty" | "unread";
export type Family = "evm" | "solana" | "bitcoin" | "starknet";

/**
 * Why a row has its status, as a stable code (the `reason` sentence may change wording; the code does not).
 * Set on EVM rows; see EXPOSURE_EXPLANATIONS for the longer text.
 */
export type ExposureCode =
  | "EVM_SENT"
  | "EVM_7702_DELEGATED"
  | "EVM_KEY_SHOWN_ON_OTHER_CHAIN"
  | "EVM_NEVER_SENT"
  | "EVM_CONTRACT"
  | "EVM_CONTRACT_ON_OTHER_CHAIN"
  | "LEAF_VAULT"
  | "EMPTY"
  | "UNREAD";

export interface ChainExposure {
  /** Chain id in this kit ("bsc", "solana", "bitcoin", ...). */
  chain: string;
  name: string;
  status: ExposureStatus;
  /** One plain sentence. */
  reason: string;
  /** A stable code for the reason (EVM rows). */
  code?: ExposureCode;
  /** EIP-7702: the contract this account delegates to (only when the code is EVM_7702_DELEGATED). */
  delegatedTo?: string;
  /** Native balance in base units (wei, lamports, satoshis); null when unread. */
  balance: bigint | null;
  symbol: string;
  decimals: number;
  /** The part of the balance under an exposed key (0 unless status is "exposed"). */
  atRisk: bigint;
  /** EVM and Starknet: transactions sent from the address on this chain. */
  nonce?: number;
  /** Bitcoin: the address type. */
  addressType?: string;
  /** Why the chain could not be read. */
  error?: string;
  /** Solana: SPL Token and Token-2022 accounts owned by the address (when token scanning is on). */
  tokens?: import("./solana-tokens.js").SolanaTokenHolding[];
  /** Solana: why the token accounts could not be read (the native row is still valid). */
  tokensError?: string;
}

export interface ExposureReport {
  address: string;
  family: Family;
  /** The verdict for the address as a whole. */
  exposure: Exclude<ExposureStatus, "empty" | "unread"> | "unknown";
  reason: string;
  /** Chains where the key was shown. */
  exposedOn: string[];
  chains: ChainExposure[];
  /** Unix ms. */
  checkedAt: number;
}
