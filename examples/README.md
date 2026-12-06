# Examples

Build first (`npm run build`), then run from the repository root. They import the package by its name, which Node
resolves to this checkout.

| File | What it shows | Network |
|---|---|---|
| `scan.mjs <address>` | the exposure report for any EVM, Solana or Bitcoin address | public RPCs |
| `verify-vector.mjs` | verify a kit test-vector signature, and see a tampered one fail | none |
| `new-vault.mjs` | a new phrase, its tree (about 30 s), the vault address, a signed batch and its relay request | none |
| `send-from-vault.mjs` | read a vault's state and relay a signed transfer (dry run unless `--send`) | RPC + relay |
