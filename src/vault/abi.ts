/**
 * Calldata for the Leaf Vault contracts, encoded by hand (no ABI library needed). Use it to submit a signed batch
 * yourself from any account, or to check what a relayer will send.
 */
import { addressWord, bytes32, bytesToHex, concat, hexToBytes, u256, utf8, type BytesLike, type Hex } from "../bytes.js";
import { keccak256 } from "../wots/hash.js";
import type { VaultCall } from "./digest.js";

export function selector(signature: string): Uint8Array {
  return keccak256(utf8(signature)).subarray(0, 4);
}

const CALLS = "(address,uint256,bytes)[]";
export const SIGNATURES = {
  execute: `execute(bytes32[67],uint256,bytes32[12],${CALLS},uint256,uint256)`,
  deployAndExecute: `deployAndExecute(bytes32,bytes32,bytes32[67],uint256,bytes32[12],${CALLS},uint256,uint256)`,
  proposeRecovery: "proposeRecovery(bytes32[67],uint256,bytes32[12],bytes32,uint256,uint256)",
  executeRecovery: "executeRecovery()",
  setRoot: "setRoot(bytes32)",
  setGuardian: "setGuardian(bytes32)",
  cancelRecovery: "cancelRecovery()",
  deploy: "deploy(bytes32,bytes32)",
  predict: "predict(bytes32,bytes32)",
  erc20Transfer: "transfer(address,uint256)",
} as const;

function pad32(b: Uint8Array): Uint8Array {
  const r = b.length % 32;
  return r === 0 ? b : concat(b, new Uint8Array(32 - r));
}

function words(arr: readonly BytesLike[], n: number): Uint8Array {
  if (arr.length !== n) throw new Error(`expected ${n} words`);
  return concat(...arr.map(bytes32));
}

/** ABI encoding of a (address,uint256,bytes)[] value (its tail; the caller writes the offset). */
export function encodeCalls(calls: readonly VaultCall[]): Uint8Array {
  const heads: Uint8Array[] = [];
  const tails: Uint8Array[] = [];
  let off = 32 * calls.length;
  for (const c of calls) {
    heads.push(u256(off));
    const data = hexToBytes(c.data ?? "0x");
    const t = concat(addressWord(c.target), u256(c.value ?? 0), u256(96), u256(data.length), pad32(data));
    tails.push(t);
    off += t.length;
  }
  return concat(u256(calls.length), ...heads, ...tails);
}

export interface SignedBatch {
  sig: readonly BytesLike[];
  leafIndex: number | bigint;
  authPath: readonly BytesLike[];
  calls: readonly VaultCall[];
  maxRelayFee: bigint | number | string;
  deadline: bigint | number | string;
}

/** LeafVault.execute calldata. */
export function encodeExecute(b: SignedBatch): Hex {
  const head = 32 * (67 + 1 + 12 + 3);
  return bytesToHex(
    concat(selector(SIGNATURES.execute), words(b.sig, 67), u256(b.leafIndex), words(b.authPath, 12), u256(head), u256(b.maxRelayFee), u256(b.deadline), encodeCalls(b.calls)),
  );
}

/** LeafVaultFactory.deployAndExecute calldata: the first spend of a vault that is not deployed yet. */
export function encodeDeployAndExecute(b: SignedBatch & { firstRoot: BytesLike; salt: BytesLike }): Hex {
  const head = 32 * (2 + 67 + 1 + 12 + 3);
  return bytesToHex(
    concat(
      selector(SIGNATURES.deployAndExecute),
      bytes32(b.firstRoot),
      bytes32(b.salt),
      words(b.sig, 67),
      u256(b.leafIndex),
      words(b.authPath, 12),
      u256(head),
      u256(b.maxRelayFee),
      u256(b.deadline),
      encodeCalls(b.calls),
    ),
  );
}

/** LeafVault.proposeRecovery calldata (a guardian-tree leaf proposes a new main root). */
export function encodeProposeRecovery(b: Omit<SignedBatch, "calls"> & { newRoot: BytesLike }): Hex {
  return bytesToHex(
    concat(selector(SIGNATURES.proposeRecovery), words(b.sig, 67), u256(b.leafIndex), words(b.authPath, 12), bytes32(b.newRoot), u256(b.maxRelayFee), u256(b.deadline)),
  );
}

export const encodeSetRoot = (newRoot: BytesLike): Hex => bytesToHex(concat(selector(SIGNATURES.setRoot), bytes32(newRoot)));
export const encodeSetGuardian = (root: BytesLike): Hex => bytesToHex(concat(selector(SIGNATURES.setGuardian), bytes32(root)));
export const encodeCancelRecovery = (): Hex => bytesToHex(selector(SIGNATURES.cancelRecovery));
export const encodeExecuteRecovery = (): Hex => bytesToHex(selector(SIGNATURES.executeRecovery));
export const encodeErc20Transfer = (to: string, amount: bigint | number | string): Hex =>
  bytesToHex(concat(selector(SIGNATURES.erc20Transfer), addressWord(to), u256(amount)));
