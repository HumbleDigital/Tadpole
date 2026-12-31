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
- PR10 changes `package.json` to `"type": "module"`, version `2.0.0`, with `bin: { "tadpole": ... }`. The package stays private and unpublished.

## Commands

- `tadpole demo`
- `tadpole snapshot <pool>`
- `tadpole watch <pool...>` with `--json`, `--format`, `--replay <file>`, and `--record <file>`
- `tadpole decode [<pool>]`
- `tadpole inspect [<account>]`
- Optional `tadpole discover <mint>`, which needs a user-supplied SolanaTracker key. Core commands never load that client.

`decode` uses the typed venue registry in `src/venues`. Tadpole 2.0 removes `idl/manifest.json`. Supported venues are Raydium AMM v4, CPMM, CLMM, and LaunchLab, Meteora DLMM, DAMM v2, and dynamic bonding curve, Pump.fun bonding curve, and Pump AMM. Program ids are listed in `docs/cli-contract.md`. Raydium CLMM, Raydium LaunchLab, Meteora DLMM, Meteora DAMM v2, and Meteora dynamic bonding curve land with 2.0.

Pump.fun bonding curve accounts need `--base-mint` or `--quote-mint`.

## Exit codes

These codes apply to every command. Success exits `0`. Usage error exits `2`. RPC failure exits `3`. Decode failure exits `4`.

## Removals and streams

- 2.0 removes `VAULT_ENCODING`.
- 2.0 removes `idl/manifest.json`.
- 2.0 removes `logs/app.log` and `logs/poolTicks.log`.
- An explicit output format from `--json`, `--format`, `--output-format`, `TADPOLE_OUTPUT_FORMAT`, or the config file always wins over TTY detection. `text` on a pipe writes text.
- When no output format is set, Tadpole writes text on a TTY and NDJSON otherwise.
- Logs always go to stderr.
- Recording happens only via `--record`.
- Credentials in URLs are redacted everywhere.

## Configuration

Precedence is CLI flags, then environment variables, then an optional JSON config file, then defaults. Custom RPC URLs and API keys come only from environment variables.

- Primary RPC URL: `TADPOLE_RPC_URL`, then `RPC_URL`. Default `https://api.mainnet-beta.solana.com`.
- Fallback RPC URL: `TADPOLE_RPC_FALLBACK_URL`.
- SolanaTracker API key: `SOLANATRACKER_DATA_API_KEY`.
- Other settings use the `TADPOLE_*` names in `docs/cli-contract.md`.
- `TADPOLE_POOLS` and `TADPOLE_CANDLE_INTERVALS` are comma-separated. Whitespace around each entry is trimmed. Empty entries are rejected.
- Unset `outputFormat` means `auto`.

## PoolTick, events, and recordings

- `PoolTick` schema version is `1`. Prices are quote units per base unit. Raw reserves are integer strings in JSON. Slot and freshness (`stalenessMs`) are included. Reserve changes use `kind: "reserveChange"`.
- UI reserves are required numbers. If mint decimals cannot be read from SPL Token or Token-2022 mint accounts, that pool emits an `error` event and no ticks.
- Ticks include `health` (`fresh`, `stale`, or `closed`), rolling quote-reserve change over 60 seconds (`quoteReserveChangeNet` and `quoteReserveChangeAbs`, labeled as reserve change and not volume), and `priceImpactCp` for constant-product venues.
- Candles are a separate `candle` event with the shared envelope plus `interval`, open, high, low, close, period start and end, and `updateCount`. Candles are price candles from observed ticks, not traded volume.
- Events `stale`, `gap`, `closed`, `migrated`, `candle`, `error`, and `providerSwitch` share `version`, `pool`, `venue`, `slot`, and `tsMs`. The discriminator field is `type`. `ProviderSwitchEvent` extends that envelope.
- `error` carries `reason` and `message`. Reason codes are `decimalsUnavailable`, `decodeFailed`, `unsupportedVenue`, and `accountClosed`.
- `--record` writes NDJSON. The first line is a header with `format`, `version`, `created`, and `tadpoleVersion`. Later lines are snapshot results, account updates, slot notifications, and lifecycle markers such as disconnect, reconnect, and provider switch. `watch --replay` and `demo` reuse that file. Recordings omit endpoints, URLs, and keys. A bad record file exits `4`.

## Decode and inspect

- `decode` and `inspect` take a positional address for an RPC fetch, or `--data` with `--owner` for offline work.
- Decimals are read from chain. Unresolved decimals are a decode failure. Decode and inspect never emit null UI reserves.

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
| `logs/poolTicks.log`                                                                                  | Removed. Use `--record <file>`.                                                       |
| `idl/manifest.json`                                                                                   | Removed. `decode` uses the typed venue registry.                                      |
