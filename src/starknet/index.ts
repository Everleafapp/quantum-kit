/**
 * starknet: the Starknet leaf account's signature scheme (WOTS+ over Poseidon, trees of one-time keys) and a signer
 * that returns the account's signature layout. Byte for byte what Everleafapp/leaf-account-starknet verifies.
 * For a starknet.js signer, use that repository's `signer/` package.
 */
export { P, hades, poseidonHash, poseidonHashMany } from "./poseidon.js";
export * from "./scheme.js";
export { shortString, newSeed, seedBytes, seedFelt, pubSeedOf, chainSecrets, LABEL_SEED, LABEL_PUBSEED, LABEL_LEAF } from "./keys.js";
export { buildTree, treeFromLeaves, leafAt, rootOf, authPath, treeToJson, treeFromJson, type LeafTree } from "./tree.js";
export { StarknetLeafSigner, type StarknetLedgerState, type StarknetLeafKind } from "./sign.js";
