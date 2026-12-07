# Destination guard, read-only mainnet run (2026-12-07)

Public RPCs from `src/exposure/chains.ts`. Reads only (`eth_getCode`, `eth_getTransactionCount`, `eth_call`,
`getAccountInfo`); nothing signed or sent.

## Factory and implementation code per chain

`isVaultUsableOn(chain)` for every EVM chain in the kit:

| Chain | Result |
|---|---|
| ethereum | NO_VAULT_FACTORY (not in the deployment list; `eth_getCode` of the factory address on Ethereum returns `0x`) |
| elysium, bsc, base, arbitrum, avalanche, hyperevm, robinhood, megaeth, arc, monad, xlayer, stable | VAULT_CHAIN_OPEN (factory and implementation have code) |

## CLI

```text
$ quantum-kit check-destination 0x000000000000000000000000000000000000dEaD --chain ethereum
REFUSE NO_VAULT_FACTORY: There is no Leaf Vault factory on Ethereum. A vault address there belongs to nobody: coins sent to it could not be moved again. Pick a chain where the factory is deployed.
exit 3

$ quantum-kit check-destination 0x000000000000000000000000000000000000dEaD --chain bsc
WARN UNVERIFIED_VAULT_ADDRESS: The Leaf Vault factory is deployed on BNB Chain, but this address has no code yet, so it cannot be told apart from an ordinary new address. Check it is the vault address your own vault page shows, or pass its first root and salt.
exit 0

$ quantum-kit check-destination 0x8B65aa7b631596c528a4B5f9eCeda4bd5Ba7E604 --chain bsc
REFUSE NOT_A_LEAF_VAULT: This address on BNB Chain is a contract, but not a Leaf Vault.
exit 3

$ quantum-kit check-destination 11111111111111111111111111111112 --chain solana
REFUSE NO_VAULT_PROGRAM: The Leaf Vault program is not deployed on Solana mainnet. A vault address there belongs to nobody: coins sent to it could not be moved again.
exit 3
```

(`0x…dEaD` is the well-known burn address, used only as an address with no code; the implementation address is
the vault implementation itself, a contract the factory did not deploy as a vault.)
