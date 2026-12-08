# Everleaf Quantum Kit

Open-source tools for the post-quantum safety of crypto wallets, in TypeScript:

- **`exposure`**: is a wallet's public key already on-chain, and how much sits under it? EVM, Solana, Bitcoin and
  Starknet.
- **`wots`**: hash-based one-time signatures (WOTS+ over keccak256) and the Merkle tree of 4,096 of them that the
  Leaf Vault uses, byte for byte what its on-chain verifier checks.
- **`vault`**: a small SDK for the [Leaf Vault](#leaf-vault-compatibility): keys from a 24-word phrase, the tree root,
  the vault address, signed actions, and the relay request.
- **`starknet`**: the signature scheme of the [Starknet leaf account](#starknet) (WOTS+ over Poseidon) and a signer
  that returns the account's signature for a transaction hash.
- **`guard`**: may funds go to this destination as a "safe place"? A Leaf Vault address is only accepted on a chain
  where the vault factory (EVM) or program (Solana) is really deployed; everything else is refused with a stable code.
- **`quantum-kit`**: a command-line tool: `scan`, `keygen`, `sign`, `verify`, `check-destination`.

Node 20.19 or later. Three runtime dependencies, all audited, widely used libraries: `@noble/hashes`, `@scure/base`,
`@scure/bip39`. No API keys: every network read goes to public endpoints you can replace with your own.

Made by [Everleaf](https://everleaf-app.xyz). The Everleaf agent, Leafy, is at
[github.com/Everleafapp/Leafy](https://github.com/Everleafapp/Leafy).

> **The Leaf Vault is beta and has not been audited.** Keep small amounts in it. This kit is new as well; read the
> [security notes](#security-notes) before you sign anything with it.

## What quantum risk means, honestly

Almost every wallet today is protected by an elliptic-curve key (secp256k1 or ed25519). A large, error-corrected
quantum computer running Shor's algorithm could compute such a private key from its **public key**. No machine today
comes close: published estimates for secp256k1 need on the order of a thousand or more error-corrected logical qubits,
far beyond anything built so far. Nobody knows when, or whether, one will exist.

What matters now is **which public keys are already visible**:

- An Ethereum-style address is a hash of the public key. The key itself appears on-chain the first time the account
  signs a transaction (or an EIP-7702 authorization). After that it is public forever, on every EVM chain, because
  one key signs on all of them.
- A Solana address **is** the public key.
- Bitcoin depends on the address type: pay-to-public-key and Taproot outputs show the key at once; pay-to-key-hash
  and SegWit v0 addresses show it when they first spend.

Anything recorded on a public chain can be collected today and attacked later: **"harvest now, decrypt later"**.
Moving funds to a key that has never been shown, or to a wallet that has no elliptic-curve key at all, takes them out
of that pool.

Hash-based signatures such as WOTS+ rest only on the hash function. The best known quantum attack on hashes (Grover)
roughly halves their security level, so 32-byte keccak256 keeps about 128 bits against a quantum attacker. That is
**quantum-resistant**, not "quantum-proof": it assumes keccak256 stays a good hash function, as every Ethereum
contract already does. And a vault is only as safe as the chain it lives on: validators, bridges and the accounts
that pay gas still use elliptic-curve keys.

## Install

The package is not on npm yet (the package metadata is ready for it). Install it from GitHub (it builds itself on
install):

```sh
npm install github:Everleafapp/quantum-kit
npx github:Everleafapp/quantum-kit scan 0xYourAddress     # or run the CLI without installing
```

Or from a clone:

```sh
git clone https://github.com/Everleafapp/quantum-kit && cd quantum-kit
npm ci && npm run build && npm test
node dist/cli/bin.js --help
```

## CLI

```text
quantum-kit scan <address>       is the public key on-chain, and what balance sits under it?
quantum-kit keygen --dir <dir>   a new 24-word phrase, its tree of one-time keys and the vault address
quantum-kit sign --dir <dir>     sign a vault batch or a digest, once per leaf
quantum-kit verify <bundle>      check a signature the way the vault contract does
quantum-kit check-destination <address> --chain <chain>
                                 may funds go here as a safe place?
```

### scan

```sh
$ quantum-kit scan bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0
Verdict: EXPOSED. This is a Taproot address, which contains its output key: ...

$ quantum-kit scan 0xYourAddress --chains ethereum,base,bsc --json
$ quantum-kit scan 0xYourAddress --rpc bsc=https://your-node.example   # or QK_RPC_BSC=https://...
```

EVM addresses are read on 13 chains (Ethereum, Elysium, BNB Chain, Base, Arbitrum One, Avalanche C-Chain, HyperEVM,
Robinhood Chain, MegaETH, Arc, Monad, X Layer, Stable). Per chain you get: exposed / hidden / contract / Leaf Vault /
empty / unread, the nonce, the native balance and the part of it under an exposed key. Bitcoin uses an Esplora API
(mempool.space, then blockstream.info); Solana its public RPC. The exit code is 2 when the key is exposed, 0 otherwise.

Solana scans also list **SPL Token and Token-2022 accounts** owned by the address (turn it off with `--no-tokens` or
`tokens: false`): mint, raw amount, decimals, the Token-2022 extensions of the mint and the account, and warnings with
stable codes for what stops or changes a move:

| code | level | meaning |
|---|---|---|
| `TOKEN_FROZEN` | block | the account is frozen by the mint's freeze authority |
| `MINT_PAUSED` | block | the mint is paused (Token-2022 Pausable) |
| `NON_TRANSFERABLE` | block | a non-transferable (soulbound) token |
| `TRANSFER_HOOK` | block | transfers call a hook program that needs extra accounts |
| `TRANSFER_FEE` | warn | the mint charges a transfer fee; `transferFee` is the fee for moving the whole amount now |
| `PERMANENT_DELEGATE` | warn | the mint's permanent delegate can move or burn the tokens in any account |
| `CONFIDENTIAL_BALANCE` | warn | the account may also hold an encrypted balance this scan cannot read |
| `NEW_ACCOUNTS_FROZEN` | warn | new accounts for the mint start frozen (default account state) |
| `UNKNOWN_EXTENSION` | warn | an extension the kit does not know |
| `CONFIDENTIAL_MINT`, `DELEGATE_SET`, `WRAPPED_SOL`, `DISPLAY_AMOUNT_DIFFERS` | info | worth knowing, no effect on a move |

Accounts are parsed from raw bytes, not from an RPC's own parser; the parser is tested against accounts written by
the real token programs on a local validator. Token symbols and prices are not read. EVM balances are native coins
only (ERC-20 tokens are not counted yet), and nothing is priced.

Every EVM row also carries a stable `code` (`EVM_SENT`, `EVM_7702_DELEGATED`, `EVM_KEY_SHOWN_ON_OTHER_CHAIN`,
`EVM_NEVER_SENT`, `EVM_CONTRACT`, `LEAF_VAULT`, ...) with a longer text in `EXPOSURE_EXPLANATIONS`. An account with an
**EIP-7702 delegation** is reported as exposed, with the delegation target in `delegatedTo`: the account's own ECDSA
key signed the authorization and keeps full control (it can send, re-delegate or remove the delegation), so
delegating, even to a contract that checks post-quantum signatures, does not retire the key.

### check-destination

```sh
$ quantum-kit check-destination 0xYourVault --chain ethereum
REFUSE NO_VAULT_FACTORY: There is no Leaf Vault factory on Ethereum. A vault address there belongs to nobody: ...

$ quantum-kit check-destination 0xYourVault --chain bsc --root 0x<first root> --salt 0x<salt>
OK PREDICTED_VAULT: The vault address matches its first root and salt, and the Leaf Vault factory is deployed ...
```

A vault address can be computed for any chain, but on a chain without the factory nobody can ever sign for it, so
coins sent there are stuck. The guard checks, in this order: the address format; that the chain has the factory
(EVM) or the program (Solana) in the kit's deployment list; then, reading the chain, that the factory and its
implementation have code, that a destination with code is a vault the factory deployed, and that a destination
without code has never sent a transaction (with `--root`/`--salt` it must also be their predicted address). A
Starknet destination must answer as a leaf account. A chain that does not answer is a refusal, never a pass.

| Code | Level | Meaning |
|---|---|---|
| `VAULT_CHAIN_OPEN`, `DEPLOYED_VAULT`, `PREDICTED_VAULT`, `LEAF_ACCOUNT` | ok | the destination is a vault, or can become one |
| `UNVERIFIED_VAULT_ADDRESS`, `UNDEPLOYED_ACCOUNT` | warn | the chain is fine, but an empty address cannot be told apart from a new ordinary one |
| `PLAIN_ADDRESS` | warn | `--kind address`: an ordinary wallet, not hash-based |
| `NO_VAULT_FACTORY` | refuse | an EVM chain without the factory (for example Ethereum mainnet) |
| `NO_VAULT_PROGRAM` | refuse | a Solana cluster without the vault program (all of them, as of 2026-12-07) |
| `FACTORY_NOT_DEPLOYED` | refuse | the chain is listed, but the factory or implementation has no code |
| `NOT_A_LEAF_VAULT`, `NOT_A_LEAF_ACCOUNT` | refuse | a contract or account that is not a vault |
| `DESTINATION_HAS_SENT` | refuse | the address has signed (a nonce, or an EIP-7702 delegation): it is an ordinary key |
| `PREDICTION_MISMATCH` | refuse | not the vault address of the given root and salt |
| `CHAIN_UNREAD`, `UNKNOWN_CHAIN`, `BAD_ADDRESS`, `WRONG_KIND` | refuse | could not check, or not a valid input |

In code:

```ts
import { checkDestinationStatic, checkDestination, isVaultUsableOn } from "@everleaf/quantum-kit/guard";

checkDestinationStatic({ family: "evm", chain: "ethereum", address }).code;   // "NO_VAULT_FACTORY", no network
(await checkDestination({ family: "evm", chain: "base", address })).allowed;  // reads Base
(await isVaultUsableOn(56)).code;                                              // "VAULT_CHAIN_OPEN" on BNB Chain
```

The static check is synchronous and browser-safe; run it in every planner before building a transaction.

### keygen, sign, verify

```sh
# 1. A new vault key: writes phrase.txt (mode 0600), tree-0-0.json (public leaves), vault.json (address)
quantum-kit keygen --dir ./my-vault

# 2. Send funds to the vault address it printed (same address on every chain with the factory).

# 3. First spend: deploys the vault and sends 0.01 BNB, signed with the next unused leaf
quantum-kit sign --dir ./my-vault --chain 56 --to 0xRecipient --value 10000000000000000 \
  --max-relay-fee 300000000000000 --deploy --out batch.json

# 4. Check it, then hand batch.json's "relay" object to a relayer, or submit its "calldata" yourself
quantum-kit verify batch.json --root <the vault's root>
```

`sign` writes the leaf to `ledger.json` **before** it computes the signature and never offers that leaf again. Pass
`--min-leaf` with the vault's on-chain `nextLeaf()` whenever the ledger might be behind (a new machine, a restore).
`sign --reserved` uses the 16 reserved leaves, which can only regrow the tree or manage the guardian.
`sign --digest 0x..` signs a raw 32-byte digest with either tree.

## SDK

```ts
import { scan, exposure, wots, vault } from "@everleaf/quantum-kit";

// Exposure
const report = await scan("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
console.log(report.exposure, report.exposedOn);
for (const c of report.chains) console.log(c.name, c.status, exposure.formatUnits(c.atRisk, c.decimals), c.symbol);

// Your own endpoints
await exposure.scanEvm(addr, { chains: [exposure.evmChain("bsc")!], rpcs: { bsc: ["https://your-node.example"] } });

// One-time signatures
const seed = vault.phraseToSeed(phrase);
const ctx = { pubSeed: wots.pubSeedOf(seed), kind: wots.KIND_MAIN, epoch: 0 };
const sig = wots.wotsSign(seed, ctx, 0, digest); // ONE USE PER LEAF
```

A vault, end to end ([examples/](examples/) has runnable versions):

```ts
import { vault } from "@everleaf/quantum-kit";

const seed = vault.phraseToSeed(phrase);
const tree = vault.growTree(seed, { onProgress: (n) => console.log(n, "/ 4096") }); // ~30 s; cache tree.levels[0]
const salt = tree.ctx.pubSeed;
const address = vault.predictVaultAddress(tree.root, salt); // = LeafVaultFactory.predict(root, salt)

const ledger = new vault.FileLedger("./ledger.json"); // or your own LeafLedger
const state = await vault.readVault(["https://bsc-rpc.publicnode.com"], address);
const signed = await vault.signExecute(
  tree,
  {
    chainId: 56,
    vault: address,
    calls: [vault.sendNative(to, 10n ** 16n), vault.sendToken(usdt, to, 5_000_000n)],
    maxRelayFee: 3n * 10n ** 14n,
    deadline: Math.floor(Date.now() / 1000) + 3600,
    minLeaf: state.nextLeaf,
  },
  ledger,
);

const deploy = state.deployed ? undefined : { firstRoot: tree.root, salt };
const { txHash } = await vault.submitRelay(56, vault.toRelayRequest(signed, deploy));
// or send it yourself: vault.encodeExecute(signed) to the vault, or
// vault.encodeDeployAndExecute({ ...signed, ...deploy }) to the factory.
```

Other actions: `vault.regrow(vaultAddr, newRoot)` (sign with `reserved: true`), `vault.setGuardian(vaultAddr, root)`,
`vault.cancelRecovery(vaultAddr)`, `vault.contractCall(target, data, value)`, and `vault.signRecovery(guardianTree, ...)`
with `vault.encodeProposeRecovery(...)` for a guardian.

### The relay request

`POST https://everleaf-app.xyz/api/relay/:chain` (`:chain` is `bsc`, `base`, `elysium`, ...: `vault.RELAY_CHAINS`)
answers `{ "txHash": "0x..." }`. Anyone can run a relayer; the vault repays the relayer's gas in the native coin, never
more than the signed `maxRelayFee`, and a relayer can only submit exactly what was signed.

```jsonc
{
  "vault": "0x…",                 // the vault address
  "sig": "0x…",                   // the 67 chain values concatenated: 2,144 bytes
  "leafIndex": 0,
  "authPath": ["0x…", "…"],       // 12 hashes, bottom first
  "calls": [{ "to": "0x…", "value": "10000000000000000", "data": "0x" }],  // 1 to 16 calls, value in wei
  "maxRelayFee": "300000000000000",  // wei of the native coin
  "deadline": 1900000000,         // unix seconds
  "deployRoot": "0x…",            // first spend only: the first root …
  "salt": "0x…"                   // … and the public seed
}
```

## Starknet

Every Starknet account is a contract with its own signature check, so "exposed" depends on the account:

| Account | Verdict |
|---|---|
| Not deployed yet (funds sent to a counterfactual address) | hidden: only a hash of the key and settings is on-chain |
| Deployed, STARK-curve key (OpenZeppelin, Argent, Braavos by default): `get_public_key`, `getPublicKey`, `get_signers`, or a STARK-key `get_owner` | exposed: the key is stored on-chain and was in the deployment |
| Deployed, owner is an Ethereum address (secp256k1) or another signer type known only by its GUID | exposed once the account has sent a transaction, hidden before |
| A [leaf account](https://github.com/Everleafapp/leaf-account-starknet) (`signer_info`) | vault: hash-based one-time keys, no elliptic-curve key |
| Anything else deployed | contract: the scanner cannot tell which key signs |

```sh
$ quantum-kit scan 0x04a1...                     # 41 to 64 hex digits: read as Starknet (40 is EVM)
$ quantum-kit scan 0x04a1... --rpc starknet=https://your-node.example/rpc/v0_10
```

STRK and ETH balances are read with `balance_of`; other tokens are not listed. Public RPCs by default
(`STARKNET_RPCS`), JSON-RPC spec 0.10.

The `starknet` module signs for the leaf account without starknet.js:

```ts
import { starknet } from "@everleaf/quantum-kit";

const seed = starknet.newSeed();                              // 32 bytes, keep offline
const tree = starknet.buildTree(seed, 0, 10);                 // single thread; slow in JavaScript, build once
const signer = new starknet.StarknetLeafSigner(seed, tree, { epoch: 0, nextTx: 0, nextMsg: 0 }, saveLedger);
const signature = signer.sign(txHash);                        // [leaf, 66 chain values, 10 path nodes]
```

It produces the same keys, roots and signatures as the leaf account's own signer (vectors in
`test/vectors/starknet`). For deploying and sending transactions with starknet.js, use that repository's `signer/`
package. The scheme: [leaf-account-starknet/docs/SCHEME.md](https://github.com/Everleafapp/leaf-account-starknet/blob/main/docs/SCHEME.md).
The leaf account is beta and not audited.

## Leaf Vault compatibility

A Leaf Vault is a smart-contract wallet whose only signer is a Merkle tree of 4,096 WOTS+ one-time keys (height 12).
Leaves 0 to 4079 sign any batch of calls; the last 16 (4080 to 4095) are reserved for regrowing the tree (`setRoot`)
and for the optional guardian tree (`setGuardian`, `cancelRecovery`). Each leaf signs once; the vault keeps counters
and refuses any leaf below them.

| Contract | Address (same on every chain) |
|---|---|
| LeafVaultFactory | `0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF` |
| LeafVault (implementation) | `0x8B65aa7b631596c528a4B5f9eCeda4bd5Ba7E604` |

Deployed and verified on Sourcify (exact match) on: [Elysium](https://repo.sourcify.dev/99901/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[BNB Chain](https://repo.sourcify.dev/56/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[HyperEVM](https://repo.sourcify.dev/999/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[Base](https://repo.sourcify.dev/8453/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[Robinhood Chain](https://repo.sourcify.dev/4663/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[Arbitrum One](https://repo.sourcify.dev/42161/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[Avalanche](https://repo.sourcify.dev/43114/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[Arc](https://repo.sourcify.dev/5042/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[Monad](https://repo.sourcify.dev/143/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[X Layer](https://repo.sourcify.dev/196/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[Stable](https://repo.sourcify.dev/988/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF),
[MegaETH](https://repo.sourcify.dev/4326/0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF)
(implementation: same links with `0x8B65aa7b631596c528a4B5f9eCeda4bd5Ba7E604`). Not on Ethereum mainnet.

How this kit is held to the contracts:

1. **Reference vectors.** `test/vectors/reference/` holds the contracts' own test vectors (keys, signatures, a full
   4,096-leaf tree, digests), which the contracts' Foundry suite checks against `LeafVerifier.sol` and `LeafVault.sol`.
   The kit reproduces every value byte for byte (`npm run test:full` also rebuilds the whole tree).
2. **The verifier itself.** `compat/foundry/` runs an unchanged copy of the deployed `LeafVerifier.sol` over signatures
   the kit made (a main and a guardian tree from a fresh test seed), and over tampered versions of them, which it must
   reject.
3. **The deployed bytecode.** `compat/foundry/test/ForkLeafVault.t.sol` replays kit-signed transactions against the
   real factory and vault on a fork of BNB Chain or Base: the kit's predicted address equals `factory.predict()`, the
   first spend deploys the vault through `deployAndExecute`, a batch repays its relayer, a replay is refused, a reserved
   leaf sets a guardian, and a guardian recovery is installed after the 7-day delay. ABI encodings are also checked
   against Foundry's `cast calldata`.

### The scheme in one screen

```text
H(pubSeed, adrs, data) = keccak256(pubSeed || adrs || data)        n = 32 bytes, w = 16, 67 chains, height 12
adrs = type << 248 | kind << 240 | epoch << 208 | a << 176 | b << 160 | c << 144
  type 0 chain step (a leaf, b chain, c step) · type 1 leaf (a leaf) · type 2 node (a index, b height)
  kind 0 main tree, 1 guardian tree · epoch = the tree's number

pubSeed = keccak256(seed || "everleaf/leafvault/v1/pubseed")                  also the factory salt
leafKey = keccak256(seed || "everleaf/leafvault/v1/<epoch | g<epoch>>/<leaf>")
sk_i    = keccak256(leafKey || uint256(i)), i = 0..66
digest  -> 64 base-16 digits (high nibble first) + 3 checksum digits of sum(15 - d)
sig_i   = chain_i walked d_i steps from sk_i;  leaf = H(adrs type 1, pk_0 || ... || pk_66)
```

Digests: `execute = keccak256(abi.encode(keccak256("everleaf/leafvault/v1/execute"), chainId, vault, epoch,
leafIndex, callsHash, maxRelayFee, deadline))`, with `callsHash` the keccak256 of the concatenated
`keccak256(abi.encode(keccak256("everleaf/leafvault/v1/call"), target, value, keccak256(data)))`; recovery uses
`"everleaf/leafvault/v1/recover"` with `guardianEpoch` and `newRoot`. See [docs/SCHEME.md](docs/SCHEME.md).

## Security notes

- **The phrase is the vault.** 24 words carry the 32-byte seed directly. Anyone who has them can sign. Write them on
  paper, keep them offline, and delete `phrase.txt` once you have. One phrase belongs to one vault.
- **Never reuse a one-time key.** A WOTS+ leaf that signs two different messages gives away enough to forge a third
  signature. A signature that left your machine counts as used even if the transaction failed or was never sent. Always
  sign through a ledger that records the leaf first (`FileLedger`, or your own `LeafLedger` backed by a database), and
  after restoring on a new machine start from the vault's on-chain `nextLeaf()` plus a safety gap.
- **Two machines, one phrase, two ledgers** is the classic way to reuse a leaf. Sign from one place.
- **Tree files and ledgers are public data** (leaf hashes and leaf numbers). A tree file from another phrase is
  detected: the CLI recomputes 16 leaves from the seed before it signs.
- **Check the root.** `verify` without `--root` only proves a bundle is internally consistent. Compare against the
  vault's on-chain `root()` before you trust it.
- **Beta.** The Leaf Vault contracts are not audited. Keep amounts small.
- The scanner sends the address you scan to the RPC and API providers it uses. Use your own endpoints for privacy.

Report security issues to leaf@everleaf-app.xyz.

## Development

```sh
npm ci
npm test                 # unit tests (about 2 s)
npm run test:full        # also rebuilds a full 4,096-leaf tree (about 30 s)
npm run vectors          # regenerate test/vectors/kit/wots.json and the leaf caches (about 1 min)
npm run vectors:vault    # regenerate test/vectors/kit/vault.json
cd compat/foundry && forge test -vv
```

## License

[MIT](LICENSE)
