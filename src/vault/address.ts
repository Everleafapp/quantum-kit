/**
 * Where a vault lives before it exists. LeafVaultFactory deploys each vault as an ERC-1167 clone of one implementation
 * at a CREATE2 address fixed by (firstRoot, salt), and the salt is the vault's WOTS+ public seed. So the address is
 * known, and can receive funds, as soon as the first tree is built; the first spend deploys it.
 */
import { bytes32, bytesToHex, concat, hexToBytes, type BytesLike, type Hex } from "../bytes.js";
import { keccak256 } from "../wots/hash.js";

/** LeafVaultFactory: one address on every chain it is deployed on (verified on Sourcify). */
export const LEAF_VAULT_FACTORY: Hex = "0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF";
/** The LeafVault implementation the factory deployed in its constructor (same on every chain). */
export const LEAF_VAULT_IMPLEMENTATION: Hex = "0x8B65aa7b631596c528a4B5f9eCeda4bd5Ba7E604";

/** Chains with the factory deployed, by EVM chain id. */
export const LEAF_VAULT_CHAINS: Readonly<Record<number, string>> = {
  99901: "Elysium",
  56: "BNB Chain",
  999: "HyperEVM",
  8453: "Base",
  4663: "Robinhood Chain",
  42161: "Arbitrum One",
  43114: "Avalanche C-Chain",
  5042: "Arc",
  143: "Monad",
  196: "X Layer",
  988: "Stable",
  4326: "MegaETH",
};

/** The ERC-1167 minimal proxy creation code for an implementation (OpenZeppelin Clones). */
export function cloneInitCode(implementation: string): Uint8Array {
  return concat(hexToBytes("0x3d602d80600a3d3981f3363d3d373d3d3d363d73"), hexToBytes(implementation), hexToBytes("0x5af43d82803e903d91602b57fd5bf3"));
}

/** EIP-55 checksum casing. */
export function toChecksumAddress(a: string): Hex {
  const lower = a.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{40}$/.test(lower)) throw new Error("not an address");
  const h = bytesToHex(keccak256(new TextEncoder().encode(lower))).slice(2);
  let out = "0x";
  for (let i = 0; i < 40; i++) out += parseInt(h[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out as Hex;
}

/** CREATE2: keccak256(0xff || deployer || salt || keccak256(initCode))[12:]. */
export function create2Address(deployer: string, salt: BytesLike, initCodeHash: BytesLike): Hex {
  const h = keccak256(concat(new Uint8Array([0xff]), hexToBytes(deployer), bytes32(salt), bytes32(initCodeHash)));
  return toChecksumAddress(bytesToHex(h.subarray(12)));
}

/**
 * The vault address for (firstRoot, salt): LeafVaultFactory.predict(firstRoot, salt). The salt is the public seed.
 * Pass another factory/implementation only for a fork or a test deployment.
 */
export function predictVaultAddress(
  firstRoot: BytesLike,
  salt: BytesLike,
  factory: string = LEAF_VAULT_FACTORY,
  implementation: string = LEAF_VAULT_IMPLEMENTATION,
): Hex {
  const s = keccak256(concat(bytes32(firstRoot), bytes32(salt)));
  return create2Address(factory, s, keccak256(cloneInitCode(implementation)));
}
