<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Tadpole 2.0 CLI contract

This document is the frozen CLI contract for Tadpole 2.0. Implementation of the commands lands in later pull requests. Legacy JavaScript scripts stay in place until a later removal change.

## Package

- Package name: `@humbledigital/tadpole`
- Publish status: unpublished (`"private": true`)
- Binary name: `tadpole`
- `engines.node`: `>=24.0.0`

## Commands

| Command                   | Purpose                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `tadpole demo`            | Run the built-in demonstration flow.                                                                         |
| `tadpole snapshot <pool>` | Print one snapshot for a pool.                                                                               |
| `tadpole watch <pool...>` | Stream pool ticks. Flags: `--json`, `--replay <file>`, `--record <file>`.                                    |
| `tadpole decode`          | Decode a pool or account using the IDL manifest.                                                             |
| `tadpole inspect`         | Inspect a raw account.                                                                                       |
| `tadpole discover <mint>` | Optional. Requires a user-supplied SolanaTracker API key. Core commands never load the SolanaTracker client. |

## Output

- Logs go to stderr.
- Ticks go to stdout as NDJSON.
- Recording happens only when `--record` is set.
- Tadpole 2.0 removes `VAULT_ENCODING`.
- Tadpole 2.0 removes the `logs/app.log` and `logs/poolTicks.log` files.

## Configuration sources

Precedence is CLI flags, then environment variables, then an optional JSON config file, then defaults.

Custom primary RPC URL, fallback RPC URL, and API keys come only from environment variables. The default RPC is Solana public mainnet (`https://api.mainnet-beta.solana.com`).

## Legacy mapping

| Legacy entry                                                                                          | Tadpole 2.0 equivalent                                                                |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `npm run app -- <TOKEN_MINT>` / `node app.js <TOKEN_MINT>`                                            | `tadpole discover <mint>` then `tadpole snapshot <pool>` or `tadpole watch <pool...>` |
| `npm run inspect -- <ACCOUNT_PUBKEY>` / `node inspectAccount.js <ACCOUNT_PUBKEY>`                     | `tadpole inspect`                                                                     |
| `npm run decode:pool -- <POOL_STATE_PUBKEY> <MARKET>` / `node tools/decodePool.js ...`                | `tadpole decode`                                                                      |
| `npm run price:pool -- <POOL_STATE_PUBKEY> <TOKEN_MINT> <MARKET>` / `node tools/priceFromPool.js ...` | `tadpole snapshot <pool>`                                                             |
| Interactive snapshot path inside `app.js`                                                             | `tadpole snapshot <pool>`                                                             |
| Interactive live path inside `app.js`                                                                 | `tadpole watch <pool...>`                                                             |
| `VAULT_ENCODING`                                                                                      | Removed. Vault decoding no longer uses this switch.                                   |
| `logs/app.log`                                                                                        | Removed. Logs go to stderr.                                                           |
| `logs/poolTicks.log`                                                                                  | Removed. Ticks go to stdout as NDJSON. Use `--record <file>` to write a recording.    |

## Migration notes

These notes repeat the contract so a later README rewrite can quote one source.

- The 2.0 package is `@humbledigital/tadpole`. It stays unpublished (`private`). The binary is `tadpole`.
- Node.js `>=24.0.0` is required.
- Commands are `demo`, `snapshot <pool>`, `watch <pool...>` (with `--json`, `--replay <file>`, `--record <file>`), `decode`, `inspect`, and optional `discover <mint>`.
- `discover` needs a user-supplied SolanaTracker key. Core commands never load that client.
- 2.0 removes `VAULT_ENCODING` and the `logs/app.log` and `logs/poolTicks.log` files.
- Logs go to stderr. Ticks go to stdout as NDJSON. Recording happens only via `--record`.
- Each legacy script maps to the 2.0 command in the table above.
