/**
 * Vault actions: the calls a signed batch runs. Leaves 0..4079 may sign any batch; the reserved leaves 4080..4095 may
 * only sign calls to the vault's own setRoot (regrow), setGuardian and cancelRecovery, with no value.
 */
import { bytesToHex, hexToBytes, type BytesLike } from "../bytes.js";
import { RESERVED_START } from "../wots/params.js";
import { encodeCancelRecovery, encodeErc20Transfer, encodeSetGuardian, encodeSetRoot, selector, SIGNATURES } from "./abi.js";
import type { VaultCall } from "./digest.js";

const isAddr = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a);
function addr(a: string, what: string): string {
  if (!isAddr(a)) throw new Error(`${what} is not an address`);
  return a;
}
function amount(v: bigint | number | string): bigint {
  const x = BigInt(v);
  if (x < 0n) throw new Error("amount must not be negative");
  return x;
}

/** Send the native coin (wei). */
export const sendNative = (to: string, wei: bigint | number | string): VaultCall => ({ target: addr(to, "to"), value: amount(wei), data: "0x" });

/** Send an ERC-20 token (raw amount in the token's base units). */
export const sendToken = (token: string, to: string, raw: bigint | number | string): VaultCall => ({
  target: addr(token, "token"),
  value: 0n,
  data: encodeErc20Transfer(addr(to, "to"), amount(raw)),
});

/** Any contract call. */
export const contractCall = (target: string, data: BytesLike, value: bigint | number | string = 0n): VaultCall => ({
  target: addr(target, "target"),
  value: amount(value),
  data: bytesToHex(hexToBytes(data)),
});

/** Regrow: install a new main tree (built for epoch + 1). */
export const regrow = (vault: string, newRoot: BytesLike): VaultCall => ({ target: addr(vault, "vault"), value: 0n, data: encodeSetRoot(newRoot) });

/** Set, replace or remove (zero root) the guardian tree (built for guardianEpoch + 1). */
export const setGuardian = (vault: string, guardianRoot: BytesLike): VaultCall => ({ target: addr(vault, "vault"), value: 0n, data: encodeSetGuardian(guardianRoot) });

/** Cancel a recovery the guardian proposed. */
export const cancelRecovery = (vault: string): VaultCall => ({ target: addr(vault, "vault"), value: 0n, data: encodeCancelRecovery() });

const RESERVED_SELECTORS = [SIGNATURES.setRoot, SIGNATURES.setGuardian, SIGNATURES.cancelRecovery].map((s) => bytesToHex(selector(s)));

/** True if a reserved leaf (4080..4095) may sign this batch: only self-calls to setRoot, setGuardian, cancelRecovery. */
export function reservedLeafMaySign(vault: string, calls: readonly VaultCall[]): boolean {
  return calls.every((c) => {
    const data = bytesToHex(hexToBytes(c.data ?? "0x"));
    return String(c.target).toLowerCase() === vault.toLowerCase() && BigInt(c.value ?? 0) === 0n && data.length >= 10 && RESERVED_SELECTORS.includes(data.slice(0, 10) as `0x${string}`);
  });
}

/** Throws if a leaf may not sign a batch (the vault would revert with ReservedLeafCall). */
export function checkLeafForCalls(vault: string, leafIndex: number, calls: readonly VaultCall[]): void {
  if (leafIndex >= RESERVED_START && !reservedLeafMaySign(vault, calls)) {
    throw new Error("reserved leaves (4080..4095) only sign setRoot, setGuardian and cancelRecovery on the vault itself");
  }
}
