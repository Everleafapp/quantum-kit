/**
 * The digests a Leaf Vault's keys sign (LeafVault.sol):
 *
 *   callHash  = keccak256(abi.encode(keccak256("everleaf/leafvault/v1/call"), target, value, keccak256(data)))
 *   callsHash = keccak256(callHash_0 || callHash_1 || ...)
 *   execute   = keccak256(abi.encode(EXECUTE_TAG, chainId, vault, epoch, leafIndex, callsHash, maxRelayFee, deadline))
 *   recover   = keccak256(abi.encode(RECOVER_TAG, chainId, vault, guardianEpoch, leafIndex, newRoot, maxRelayFee, deadline))
 *
 * Chain id and vault stop replay on another chain or vault; epoch and leaf index stop replay on the same vault.
 */
import { addressWord, bytes32, concat, hexToBytes, u256, utf8, type BytesLike, type Hex } from "../bytes.js";
import { keccak256 } from "../wots/hash.js";

export const CALL_TAG = keccak256(utf8("everleaf/leafvault/v1/call"));
export const EXECUTE_TAG = keccak256(utf8("everleaf/leafvault/v1/execute"));
export const RECOVER_TAG = keccak256(utf8("everleaf/leafvault/v1/recover"));

/** One call a vault makes. value in wei; data hex or bytes (default empty). */
export interface VaultCall {
  target: Hex | string;
  value?: bigint | number | string;
  data?: BytesLike;
}

type Uint = bigint | number | string;

export function callHash(c: VaultCall): Uint8Array {
  return keccak256(concat(CALL_TAG, addressWord(c.target), u256(c.value ?? 0), keccak256(hexToBytes(c.data ?? "0x"))));
}

export function callsHash(calls: readonly VaultCall[]): Uint8Array {
  return keccak256(concat(...calls.map(callHash)));
}

export interface ExecuteParams {
  chainId: Uint;
  vault: string;
  /** The vault's current main-tree epoch. */
  epoch: Uint;
  leafIndex: Uint;
  calls: readonly VaultCall[];
  /** Most the relayer may be repaid, in wei of the native coin (0 = no repayment). */
  maxRelayFee: Uint;
  /** Unix seconds. */
  deadline: Uint;
}

export function executeDigest(p: ExecuteParams): Uint8Array {
  return keccak256(
    concat(EXECUTE_TAG, u256(p.chainId), addressWord(p.vault), u256(p.epoch), u256(p.leafIndex), callsHash(p.calls), u256(p.maxRelayFee), u256(p.deadline)),
  );
}

export interface RecoverParams {
  chainId: Uint;
  vault: string;
  guardianEpoch: Uint;
  leafIndex: Uint;
  newRoot: BytesLike;
  maxRelayFee: Uint;
  deadline: Uint;
}

export function recoverDigest(p: RecoverParams): Uint8Array {
  return keccak256(
    concat(RECOVER_TAG, u256(p.chainId), addressWord(p.vault), u256(p.guardianEpoch), u256(p.leafIndex), bytes32(p.newRoot), u256(p.maxRelayFee), u256(p.deadline)),
  );
}
