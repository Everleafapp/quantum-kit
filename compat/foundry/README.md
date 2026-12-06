# Solidity compatibility check

`src/LeafVerifier.sol` is an unchanged copy of the verifier library inside the deployed `LeafVault` implementation
(verified on Sourcify, see the top-level README). `test/KitVectors.t.sol` feeds it every signature in
`test/vectors/kit/` and `test/vectors/reference/` and requires that:

- each signature recovers the kit's leaf and hashes up its path to the kit's root (`LeafVerifier.verify` is true);
- a flipped signature word, a different digest or a wrong leaf index is rejected;
- the base-16 digits the contract computes equal the kit's.

No dependencies (no forge-std): the test talks to the Foundry cheatcode address directly.

```sh
cd compat/foundry && forge test -vv
```
