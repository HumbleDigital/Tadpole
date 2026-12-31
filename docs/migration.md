<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Migration notes for Tadpole 2.0

This page restates the frozen CLI contract in `docs/cli-contract.md`. Command implementations land in later pull requests. Legacy JavaScript scripts continue to work until they are removed.

## Package and runtime

- Package: `@humbledigital/tadpole`
- Unpublished: `"private": true`
- Binary: `tadpole`
- `engines.node`: `>=24.0.0`

## Commands

- `tadpole demo`
- `tadpole snapshot <pool>`
- `tadpole watch <pool...>` with `--json`, `--replay <file>`, and `--record <file>`
- `tadpole decode`
- `tadpole inspect`
- Optional `tadpole discover <mint>`, which needs a user-supplied SolanaTracker key. Core commands never load that client.

## Removals and streams

- 2.0 removes `VAULT_ENCODING`.
- 2.0 removes `logs/app.log` and `logs/poolTicks.log`.
- Logs go to stderr.
- Ticks go to stdout as NDJSON.
- Recording happens only via `--record`.

## Legacy mapping

| Legacy entry                                                                                          | Tadpole 2.0 equivalent                                                                |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `npm run app -- <TOKEN_MINT>` / `node app.js <TOKEN_MINT>`                                            | `tadpole discover <mint>` then `tadpole snapshot <pool>` or `tadpole watch <pool...>` |
| `npm run inspect -- <ACCOUNT_PUBKEY>` / `node inspectAccount.js <ACCOUNT_PUBKEY>`                     | `tadpole inspect`                                                                     |
| `npm run decode:pool -- <POOL_STATE_PUBKEY> <MARKET>` / `node tools/decodePool.js ...`                | `tadpole decode`                                                                      |
| `npm run price:pool -- <POOL_STATE_PUBKEY> <TOKEN_MINT> <MARKET>` / `node tools/priceFromPool.js ...` | `tadpole snapshot <pool>`                                                             |
| Interactive snapshot path inside `app.js`                                                             | `tadpole snapshot <pool>`                                                             |
| Interactive live path inside `app.js`                                                                 | `tadpole watch <pool...>`                                                             |
| `VAULT_ENCODING`                                                                                      | Removed                                                                               |
| `logs/app.log`                                                                                        | Removed. Logs go to stderr.                                                           |
| `logs/poolTicks.log`                                                                                  | Removed. Use stdout NDJSON or `--record <file>`.                                      |
