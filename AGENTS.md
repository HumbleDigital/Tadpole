# Coding Agent Guide

## Repo context
- Tadpole is a read-only Node.js CLI and library for decoding Solana pool accounts and streaming pool ticks.
- Source lives in `src/`. The CLI binary is `tadpole`.
- The RPC URL comes from `TADPOLE_RPC_URL`, then `RPC_URL`. The default is public mainnet.

## Primary goals
- Keep the package ESM, unpublished, and runnable on Node.js `>=24.0.0`.
- Avoid hardcoded secrets or RPC URLs in code.
- Drive decode through the typed venue registry in `src/venues`.

## Stack
- `@solana/kit` for RPC client creation and Solana interactions.
- `@solana-tracker/data-api` only for optional `tadpole discover`.
- Vitest for tests. Logs go to stderr.

## Conventions
- Prefer small modules and clear CLI usage strings.
- Use ASCII-only edits unless the file already contains Unicode.
- Data API usage is REST-only (no WebSocket/Datastream).
- Decoding is driven by `src/venues/registry.ts`.
- Environment variables are read from the process environment. Do not add dotenv.

## Quick commands
- `npm run build && node dist/cli.js demo --json`
- `node dist/cli.js inspect <ACCOUNT>`
