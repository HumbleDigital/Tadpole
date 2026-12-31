# Migrating from 1.x

Tadpole 2.0 is a breaking rewrite from the 1.x JavaScript proof of concept (`poolscanner-poc` 1.2.0, repository `HumbleDigital/TADPOLE`) to a strict TypeScript ESM CLI and library (`@humbledigital/tadpole`, repository `HumbleDigital/Tadpole`) on Node.js 24 or later under the Apache-2.0 license.

## Summary of breaking changes

- **Language and runtime:** Migrated from CommonJS JavaScript to strict TypeScript ESM on Node.js 24 or later using a single `@solana/kit` version and its codecs.
- **Unified CLI:** Replaced standalone root scripts and `npm run` wrappers with the `tadpole` binary.
- **Package name:** Renamed `poolscanner-poc` to `@humbledigital/tadpole`. The package is unpublished, so build it from source.
- **No vendor key required for core commands:** 1.x required a SolanaTracker Data API key and custom `RPC_URL` for `app.js`. In 2.0, core commands default to Solana's public mainnet RPC (`https://api.mainnet-beta.solana.com`) and need no vendor key. Pool discovery via `tadpole discover <mint>` is optional and requires your own SolanaTracker API key. See [discover](cli.md#discover).
- **Venue detection:** Removed `idl/manifest.json`, the IDL manifest used in 1.x. A typed registry in `src/venues/` uses the pool account's owner program to detect venues, and `tadpole decode` uses this registry.
- **Concentrated-liquidity pricing:** Raydium CLMM, Meteora DLMM, and Meteora DAMM v2 now price from on-chain price state (square-root price or active bin) instead of vault balance ratios.
- **Health status instead of trend labels:** Removed the 1.x state machine (`THIN_OR_STALE`, `IDLE`, `IMPULSE`, `CONFIRMING`, `TRENDING`, `FAILED`, `UNKNOWN`). Replaced it with a `health` field containing `fresh`, `stale`, or `closed`, plus separate `stale`, `gap`, `closed`, `migrated`, `candle`, `error`, and `providerSwitch` events.
- **Output streams:** Removed `logs/poolTicks.log` and `logs/app.log`. The default output format is `auto`, which prints human-readable text when stdout is a terminal and newline-delimited JSON (NDJSON) when stdout is not a terminal. An explicit format takes precedence over terminal detection. Set it with `--json`, `--format`, `--output-format`, `TADPOLE_OUTPUT_FORMAT`, or the `outputFormat` config key. `--json` selects NDJSON. If you select `text`, Tadpole writes text even when stdout is a pipe. Logs always go to stderr.

## Command mapping

| 1.x command                                                                                           | 2.0 command                                                                           |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `npm run app -- <TOKEN_MINT>` / `node app.js <TOKEN_MINT>`                                            | `tadpole discover <mint>` then `tadpole snapshot <pool>` or `tadpole watch <pool...>` |
| `npm run inspect -- <ACCOUNT_PUBKEY>` / `node inspectAccount.js <ACCOUNT_PUBKEY>`                     | `tadpole inspect <account>`                                                           |
| `npm run decode:pool -- <POOL_STATE_PUBKEY> <MARKET>` / `node tools/decodePool.js ...`                | `tadpole decode <pool>`                                                               |
| `npm run price:pool -- <POOL_STATE_PUBKEY> <TOKEN_MINT> <MARKET>` / `node tools/priceFromPool.js ...` | `tadpole snapshot <pool>`                                                             |
| Interactive snapshot path inside `app.js`                                                             | `tadpole snapshot <pool>`                                                             |
| Interactive live path inside `app.js`                                                                 | `tadpole watch <pool...>`                                                             |

## Environment variables and configuration

1.x loaded `.env` through `dotenvx` wrappers in `package.json`. 2.0 uses a typed configuration loader (`src/config.ts`) with precedence: CLI flags, environment variables, optional JSON config file, then defaults.

| 1.x variable                 | 2.0 equivalent                                                                    | Notes                                                               |
| ---------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `RPC_URL`                    | `TADPOLE_RPC_URL`, then `RPC_URL`. Optional fallback: `TADPOLE_RPC_FALLBACK_URL`. | Optional in 2.0. Defaults to `https://api.mainnet-beta.solana.com`. |
| `SOLANATRACKER_DATA_API_KEY` | `SOLANATRACKER_DATA_API_KEY`                                                      | Required only for `tadpole discover <mint>`.                        |
| `VAULT_ENCODING`             | Removed                                                                           | Vault decoding no longer uses this switch.                          |
| `MIN_QUOTE_SOL`              | Removed                                                                           | Used only by the removed 1.x `THIN_OR_STALE` state machine.         |
| `NODE_ENV`                   | `TADPOLE_LOG_LEVEL` or `--log-level`                                              | Diagnostic logs write to stderr.                                    |

## Logging, output, and encoding

Tadpole 2.0 removes `logs/app.log`, `logs/poolTicks.log`, and `VAULT_ENCODING`.

| Area           | 1.x behavior                                                                                                                                                                         | 2.0 behavior                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logs           | Wrote diagnostic logs to `logs/app.log`.                                                                                                                                             | `logs/app.log` is removed. Tadpole always writes logs to stderr.                                                                                                                                                                                   |
| Tick output    | Wrote every printed price line to `logs/poolTicks.log`.                                                                                                                              | `logs/poolTicks.log` is removed. With the default `auto` output format, Tadpole writes text when stdout is a terminal and NDJSON otherwise. An explicit `ndjson` or `text` format applies regardless of terminal detection.                        |
| Recording      | Wrote logs and ticks to files automatically.                                                                                                                                         | Recording is opt-in with `tadpole watch <pool...> --record <file>`. Replay a recording with `tadpole watch --replay <file>`. The recording is an NDJSON file with a [header followed by raw events](output-schema.md#recording-and-replay-format). |
| Vault encoding | `VAULT_ENCODING=raw` (default) subscribed with base64 and decoded SPL token accounts locally. `VAULT_ENCODING=parsed` subscribed with `jsonParsed` and read the parsed token amount. | `VAULT_ENCODING` is removed. Vault decoding no longer uses this switch.                                                                                                                                                                            |

To save stdout and stderr to separate files, redirect them in your shell. With the default `auto` output format, redirecting stdout produces NDJSON. With an explicit `text` format, the redirected file contains text:

```bash
tadpole watch <pool> > ticks.ndjson 2> tadpole.log
```

## `PoolTick` changes

1.x wrote unversioned `PoolTick` lines to `logs/poolTicks.log` containing `state: { name, dir, reasons }` and `metrics: { netQuoteFlow_10s, netQuoteFlow_60s, netQuoteFlow_300s, flowVol_10s, flowVol_60s, depthScore }`.

2.0 writes `PoolTick` schema version `1`. See [docs/output-schema.md](output-schema.md) for every field.

| 1.x field                         | 2.0 field                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tsMs`, `slot`                    | `tsMs`, `slot`                                                                                                                                                                                                                                                                                                                                             |
| `market`                          | `venue`                                                                                                                                                                                                                                                                                                                                                    |
| `poolId`, `baseMint`, `quoteMint` | `pool`, `baseMint`, `quoteMint`                                                                                                                                                                                                                                                                                                                            |
| `priceQuotePerBase`               | `priceQuotePerBase`                                                                                                                                                                                                                                                                                                                                        |
| `baseReserveUi`, `quoteReserveUi` | Required `baseReserveUi`, `quoteReserveUi`. Raw integer amounts are in `baseReserve` and `quoteReserve`.                                                                                                                                                                                                                                                   |
| `reserveSource`                   | No corresponding field in `PoolTick` version `1`.                                                                                                                                                                                                                                                                                                          |
| `stalenessMs`                     | `stalenessMs`                                                                                                                                                                                                                                                                                                                                              |
| Rolling `metrics`                 | `quoteReserveChangeNet` and `quoteReserveChangeAbs` report net and absolute quote-reserve changes over the 60 second window in `quoteReserveChangeWindowMs`. Both are `null` until Tadpole has observed the pool for the full window. `reserveChange` contains the change in base and quote reserves since the previous tick, or `null` on the first tick. |
| `state`                           | `health`, with one of `fresh`, `stale`, or `closed`. The 1.x trend labels are removed. Tadpole also emits separate `stale`, `gap`, `closed`, `migrated`, `candle`, `error`, and `providerSwitch` events.                                                                                                                                                   |

2.0 also adds `version`, `baseDecimals`, `quoteDecimals`, and `priceImpactCp`, the constant-product price-impact estimate. Candles are separate `candle` events. Set candle intervals with `--candle-interval` or `--candle-intervals`. Candles are built from pool state, not trades, and carry no traded volume.

## Repository cleanup

- Legacy scripts (`app.js`, `inspectAccount.js`, `tools/`, `lib/`) are removed in favor of `src/`.
- `idl/manifest.json` is removed.
- Vendored third-party documentation under `docs/solanatracker/` and `docs/solana-kit/` is removed.
- Repository renamed from `HumbleDigital/TADPOLE` to `HumbleDigital/Tadpole`. Update your git remote with `git remote set-url origin https://github.com/HumbleDigital/Tadpole.git`.
