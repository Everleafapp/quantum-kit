# Solidity compatibility check

`src/LeafVerifier.sol` is an unchanged copy of the verifier library inside the deployed `LeafVault` implementation
(verified on Sourcify, see the top-level README). `test/KitVectors.t.sol` feeds it every signature in
`test/vectors/kit/` and `test/vectors/reference/` and requires that:

- each signature recovers the kit's leaf and hashes up its path to the kit's root (`LeafVerifier.verify` is true);
- a flipped signature word, a different digest or a wrong leaf index is rejected;
- the base-16 digits the contract computes equal the kit's.

No dependencies (no forge-std): the tests talk to the Foundry cheatcode address directly.

```sh
cd compat/foundry && forge test -vv
```

## Against the deployed contracts (fork)

`test/ForkLeafVault.t.sol` replays `test/vectors/kit/vault.json` (made by `npm run vectors:vault`) against the real
`LeafVaultFactory` and `LeafVault` bytecode on a fork of BNB Chain or Base. It checks that the kit's predicted address
equals `factory.predict(...)`, then sends kit-signed transactions through the deployed code: the first spend via
`deployAndExecute`, a two-call batch that repays a relayer, a replay that must fail, a reserved leaf setting a
guardian tree, and a guardian recovery installed after the 7-day delay.

```sh
QK_FORK_URL=https://bsc-rpc.publicnode.com forge test --match-contract ForkLeafVault -vv
QK_FORK_URL=https://mainnet.base.org        forge test --match-contract ForkLeafVault -vv
```

Without `QK_FORK_URL` the test does nothing (so CI needs no RPC). It needs the test vault to be undeployed on that
chain; the seed is public, so if someone deploys it, regenerate the vectors from another test seed.
