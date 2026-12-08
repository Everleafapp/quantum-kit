# Changelog

## 0.3.0 (2026-12-08)

- `exposure`: Solana scans list SPL Token and Token-2022 accounts of the address (`tokens` on the Solana row, on by
  default; `tokens: false`, `solanaTokens: false` or `--no-tokens` to skip). Accounts and mints are parsed from raw
  bytes (`parseTokenAccount`, `parseMint`), with the Token-2022 extensions that matter for a move: transfer fee (and
  the fee for moving the whole balance, `transferFeeFor`), transfer hook, permanent delegate, non-transferable,
  confidential transfers, default account state, pausable. Each holding has warnings with stable codes, `movable`,
  and the size of a new account for the mint (`newAccountSize`, for rent).
- A token read failure does not fail the scan: the native row stays and `tokensError` says why.
- Tests: synthetic layouts for every extension, and raw accounts written by the real token programs on a local
  validator (`test/vectors/solana-tokens-local.json`).

## 0.2.1 (2026-12-08)

Packaging only, no code changes.

- `bin` is written as `dist/cli/bin.js`. With `./dist/cli/bin.js`, npm 11.11 dropped the `quantum-kit` command at
  publish time (seen with `npm publish --dry-run`), so the CLI would not have been installed.
- A test now checks the publish metadata (bin form, public access, pinned registry dependencies).

## 0.2.0 (2026-12-07)

Safety fix: a Leaf Vault destination on a chain without the vault factory or program was not refused anywhere in the
kit. Coins sent to such an address cannot be moved again. Planners built on the kit should run the new guard.

- `guard` (new, also `@everleaf/quantum-kit/guard`): `checkDestinationStatic` (no network) and `checkDestination`
  (reads the chain) answer whether a destination may be used as a safe place, with a level (ok, warn, refuse) and a
  stable code. A Leaf Vault is refused on EVM chains without the factory (`NO_VAULT_FACTORY`, for example Ethereum
  mainnet), on every Solana cluster while the program is not deployed (`NO_VAULT_PROGRAM`), when the factory has no
  code (`FACTORY_NOT_DEPLOYED`), when the destination is another contract, has sent transactions or carries an
  EIP-7702 delegation, when it does not match a given root and salt, and when the chain does not answer.
  `isVaultUsableOn(chain)` checks the factory alone.
- CLI: `quantum-kit check-destination <address> --chain <chain>` (exit 3 on a refusal).
- `exposure`: EVM rows carry a stable `code`, with `EXPOSURE_EXPLANATIONS` for the longer text. EIP-7702 delegations
  get `EVM_7702_DELEGATED` and the target in `delegatedTo`; the explanation says why delegating does not retire the
  key.
- `exposure`: the Starknet scanner takes `safeClassHashes` (accounts with hash-based signers that do not answer
  `signer_info`), so other tools can use it as their only Starknet scanner.
- Packaging: no longer `private`; `files`, `sideEffects`, `publishConfig`, a `./guard` export and a `prepublishOnly`
  check, ready for npm. Not published to npm yet.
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
