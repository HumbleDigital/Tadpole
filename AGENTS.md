<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Coding Agent Guide

## Repo layout

- `src/` holds the TypeScript CLI and library. The binary is `tadpole`.
- `docs/cli-contract.md` is the CLI contract. `docs/migration.md` maps 1.x scripts to 2.0.
- `fixtures/` holds the offline demo recording and expected NDJSON.
- `scripts/check-licenses.mjs` checks dependency licenses.

## Commands

```bash
npm ci
npm run build
node dist/cli.js --help
node dist/cli.js demo
```

The package is unpublished. Run the CLI with `node dist/cli.js`.

## Checks

```bash
npm run check:licenses
npm run format:check
npm run lint
npm run typecheck
npm run build
npm test
node dist/cli.js demo --json > demo.out.ndjson
diff -u fixtures/demo.expected.ndjson demo.out.ndjson
```

## Hard rules

- Tadpole is read-only. Do not add signing, wallets, or private keys.
- Do not hardcode secrets or RPC URLs. Read them from the environment.
- Tests must not use the network. Use fixtures and the in-process fakes.
- Keep the package ESM, unpublished, and runnable on Node.js `>=24.0.0`.
- Drive decode through the typed venue registry in `src/venues`.
- Do not add dotenv. Tadpole reads the process environment.
