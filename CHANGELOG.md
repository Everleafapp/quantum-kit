# Changelog

## Unreleased

- `exposure`: Starknet. Not deployed is hidden; a deployed STARK-curve account (`get_public_key`, `getPublicKey`,
  `get_signers`, STARK-key `get_owner`) is exposed; an Ethereum-address or GUID owner is exposed once the account
  has sent a transaction; a leaf account counts as hash-based. STRK and ETH balances. `scan` detects Starknet
  addresses (0x + 41 to 64 hex digits).
- `starknet`: the leaf account's WOTS+ over Poseidon (Poseidon with StarkWare's round constants, no new dependency),
  key derivation, trees, and a signer with a ledger saved before each signature. Same vectors as
  Everleafapp/leaf-account-starknet.

## 0.1.0 (2026-12-06)

First release.

- `exposure`: public-key exposure and balance at risk for EVM addresses on 13 chains (nonce, EIP-7702 delegation,
  contracts, Leaf Vaults; one send exposes the key on every chain), Solana (always exposed) and Bitcoin (p2pk, p2pkh,
  p2sh, p2wpkh, p2wsh, p2tr via an Esplora API). Public endpoints by default, all replaceable, no API keys.
- `wots`: WOTS+ over keccak256 (n = 32, w = 16, 67 chains) and the height-12 Merkle tree, byte-for-byte compatible
  with `LeafVerifier.sol`.
- `vault`: 24-word phrase to seed, tree growth, vault address prediction (LeafVaultFactory
  `0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF`), digests, actions, calldata, signing through a write-ahead leaf
  ledger, guardian recovery, on-chain state, and the relay request.
- CLI `quantum-kit`: `scan`, `keygen`, `sign`, `verify`.
- Compatibility: the contracts' reference vectors, a Foundry suite running the deployed verifier source over kit
  signatures, and a fork test replaying kit-signed transactions against the deployed factory and vault.

The Leaf Vault contracts are beta and not audited.
