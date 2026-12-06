/**
 * Fixed parameters of the Leaf Vault's WOTS+ scheme (LeafVerifier.sol): n = 32 bytes, w = 16, so a 32-byte digest is
 * signed as 64 base-16 digits plus 3 checksum digits = 67 hash chains of 15 steps. Merkle tree of height 12.
 */
export const N = 32;
export const W = 16;
export const LOG_W = 4;
export const LEN1 = 64;
export const LEN2 = 3;
export const LEN = LEN1 + LEN2;
export const HEIGHT = 12;
export const LEAVES = 1 << HEIGHT;
/** The last 16 leaves of a main tree only sign the vault's own setRoot, setGuardian and cancelRecovery. */
export const RESERVED = 16;
export const RESERVED_START = LEAVES - RESERVED;

/** Tree kinds: a vault's main tree and its optional guardian tree. */
export const KIND_MAIN = 0;
export const KIND_GUARDIAN = 1;
export type TreeKind = typeof KIND_MAIN | typeof KIND_GUARDIAN;
