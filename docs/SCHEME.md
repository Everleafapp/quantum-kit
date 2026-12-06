# The Leaf Vault signature scheme

This is the scheme `src/wots` implements and `LeafVerifier.sol` checks on-chain. All parameters are fixed.

| | |
|---|---|
| Hash | keccak256, 32-byte output (n = 32) |
| Winternitz parameter | w = 16: a digest is 64 base-16 digits + 3 checksum digits = 67 chains of 15 steps |
| Signature | 67 × 32 bytes = 2,144 bytes |
| Tree | height 12, 4,096 leaves; leaves 4080..4095 of a main tree are reserved |
| Trees per vault | a main tree per epoch, and optionally a guardian tree per guardian epoch |

## Tweakable hash

Every hash binds the vault's public seed and a 32-byte address word:

```text
H(pubSeed, adrs, data) = keccak256(pubSeed || adrs || data)

adrs (big-endian 256-bit word) = type << 248 | kind << 240 | epoch << 208 | a << 176 | b << 160 | c << 144
  type 0  chain step   a = leaf, b = chain (0..66), c = step (0..14)
  type 1  leaf         a = leaf                       data = pk_0 || ... || pk_66
  type 2  tree node    a = node index at its height, b = height (1..12)     data = left || right
  kind    0 = main tree, 1 = guardian tree
  epoch   the tree's number: main trees count regrows, guardian trees count setGuardian calls
```

Byte layout of `adrs`: `[0] type, [1] kind, [2..5] epoch, [6..9] a, [10..11] b, [12..13] c, [14..31] zero`.

## Keys

A vault's secret is 32 bytes. Apps show it as a 24-word BIP-39 phrase whose **entropy** is the seed (no PBKDF2, no
passphrase).

```text
pubSeed = keccak256(seed || "everleaf/leafvault/v1/pubseed")
leafKey = keccak256(seed || "everleaf/leafvault/v1/" || tree || "/" || leaf)     tree = "<epoch>" or "g<epoch>"
sk_i    = keccak256(leafKey || uint256(i))                                       i = 0..66
pk_i    = chain(sk_i, from 0, 15 steps)
leaf    = H(pubSeed, adrs(1, kind, epoch, leaf), pk_0 || ... || pk_66)
```

`chain(x, s, n)` applies `x = H(pubSeed, adrs(0, kind, epoch, leaf, i, step), x)` for step = s .. s+n-1.

Labels are ASCII decimal (`everleaf/leafvault/v1/0/17`, `everleaf/leafvault/v1/g1/5`). They do not include the vault
address, so one seed must back one vault only.

## Signing and verifying

```text
digits(d) = the 64 nibbles of d, high nibble first, then the 3 base-16 digits (most significant first) of
            csum = sum(15 - digit) over the 64 message digits
sig_i     = chain(sk_i, from 0, digits_i steps)
verify:     pk_i' = chain(sig_i, from digits_i, 15 - digits_i steps); leaf' = H(adrs type 1, pk'...);
            hash leaf' up the authentication path; accept iff the result equals the stored root.
```

A wrong signature does not revert in the verifier: it yields a different root, and the vault rejects it with
`BadSignature()`.

## Tree

```text
node(h, j) = H(pubSeed, adrs(2, kind, epoch, j, h), node(h-1, 2j) || node(h-1, 2j+1)),   node(0, j) = leaf j
root       = node(12, 0)
path[h]    = node(h, (leaf >> h) ^ 1),  h = 0..11   (bottom first)
```

## What is signed

```text
CALL_TAG    = keccak256("everleaf/leafvault/v1/call")
EXECUTE_TAG = keccak256("everleaf/leafvault/v1/execute")
RECOVER_TAG = keccak256("everleaf/leafvault/v1/recover")

callHash  = keccak256(abi.encode(CALL_TAG, target, value, keccak256(data)))
callsHash = keccak256(callHash_0 || callHash_1 || ...)            (keccak256 of nothing for an empty batch)
execute   = keccak256(abi.encode(EXECUTE_TAG, chainId, vault, epoch, leafIndex, callsHash, maxRelayFee, deadline))
recover   = keccak256(abi.encode(RECOVER_TAG, chainId, vault, guardianEpoch, leafIndex, newRoot, maxRelayFee, deadline))
```

## Vault address

```text
salt    = pubSeed
address = CREATE2(LeafVaultFactory, keccak256(abi.encode(firstRoot, salt)), keccak256(ERC-1167 init code of the implementation))
```

`firstRoot` is the root of main tree 0. The address never changes when the vault regrows.

## Rules the vault enforces

- A leaf below the counter of its region is refused (`LeafUsed`). Regions: main leaves 0..4079 (`nextLeaf`), reserved
  leaves 4080..4095 (`nextReserved`), guardian leaves (`nextGuardianLeaf`). Skipping forward is allowed.
- Reserved leaves only sign self-calls to `setRoot`, `setGuardian` or `cancelRecovery`, without value.
- `setRoot` installs main tree `epoch + 1` and resets both main counters. A tree for the next epoch must be built
  with that epoch number; keys of an old epoch never verify again.
- `setGuardian(root)` sets guardian epoch `guardianEpoch + 1`; build the guardian tree for that number.
- A guardian proposal (`proposeRecovery`) can be installed by anyone after 7 days (`executeRecovery`), unless a main
  tree batch cancels it first.
