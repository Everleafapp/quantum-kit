# CI

`github-actions.yml` is the GitHub Actions workflow for this repository: unit tests on Node 20.19, 22 and 24, a
build and CLI smoke test, and the Solidity verifier suite in `compat/foundry`.

To enable it, copy it to `.github/workflows/ci.yml` and push from an account (or a token with the `workflow` scope)
that may change workflows:

```sh
mkdir -p .github/workflows && git mv ci/github-actions.yml .github/workflows/ci.yml
```

Locally, the same checks are:

```sh
npm ci && npm run build && npm test && node dist/cli/bin.js --help && node examples/verify-vector.mjs
(cd compat/foundry && forge test -vv)
```
