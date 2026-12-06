# Security

Please report vulnerabilities in this kit, or in the Leaf Vault contracts it targets, to **leaf@everleaf-app.xyz**.
Do not open a public issue for a vulnerability.

Status: the Leaf Vault contracts are **beta and not audited**, and this kit is new. Keep small amounts only.

What matters most when you use the kit:

- The 24-word phrase is the vault's only key. Keep it offline.
- Each one-time leaf signs exactly once, ever. Sign only through a ledger that records the leaf before the signature
  exists (`FileLedger` or your own `LeafLedger`), from one machine at a time.
- After a restore, start from the vault's on-chain `nextLeaf()` and skip a safety gap.
- Check bundles against the vault's on-chain `root()`, not only the root they carry.
