# Changelog

All notable changes to Tadpole are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Tadpole adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Tadpole 2.0.0 is a breaking rewrite from the 1.x JavaScript proof of concept (`poolscanner-poc` 1.2.0) to a strict TypeScript ESM CLI and library on Node.js 24 or later.

### Added

- Apache-2.0 license, `NOTICE` file for Humble Digital LLC, dependency license checks, and secret scanning in GitHub Actions.
- Typed configuration loader (`src/config.ts`) with CLI, environment variable, JSON config, and default precedence.
- Read-only RPC and WebSocket layer (`src/rpc/`) with retry backoff, rate-limit handling, and primary-to-fallback failover.
- Shared multi-pool subscription manager (`src/subscriptions.ts`) with account deduplication, subscription limits, slot monitoring, client pings, and central reconnect.
- Owner-keyed venue registry (`src/venues/`) supporting nine Solana venue families across SPL Token and Token-2022 accounts.
- Synchronized pool stream (`src/poolStream.ts`) that buffers updates during snapshots and resyncs to prevent mixed-side pricing.
- Versioned `PoolTick` output and rolling metrics (`src/metrics.ts`), including `health` status, rolling 60 second quote-reserve changes, open, high, low, and close price candles, constant-product price-impact estimates, and separate `candle`, `stale`, `gap`, `closed`, `migrated`, `error`, and `providerSwitch` events.
- Unified `tadpole` CLI (`demo`, `snapshot`, `watch`, `decode`, `inspect`, and optional `discover`) and TypeScript library entry point (`src/index.ts`).
- Offline `tadpole demo`, raw event recording, and `tadpole watch --replay <file>`.
- Settle window (`settleMs`, `TADPOLE_SETTLE_MS`, `--settle-ms`, default 400 ms) that waits for staggered same-slot related-account updates before resyncing.

### Changed

- Repository renamed to `HumbleDigital/Tadpole`.
- Package renamed from `poolscanner-poc` to `@humbledigital/tadpole`, with the binary `tadpole`. The package remains unpublished.
- The default output format is `auto`, which writes text to a terminal and NDJSON otherwise. Explicit `text` and `ndjson` formats take precedence over terminal detection. Logs always go to stderr. Recording is opt-in with `--record <file>`.
- Concentrated-liquidity pools (Raydium CLMM, Meteora DLMM, Meteora DAMM v2) now derive spot price from on-chain price state instead of vault balance ratios.
- Removed `idl/manifest.json`. Venue detection and `tadpole decode` use the typed venue registry keyed by pool account owner program.
- Replaced the 1.x trend state machine with `fresh`, `stale`, and `closed` health status.
- Made SolanaTracker pool discovery optional so core commands run against any standard Solana RPC without a vendor key.
- Live related-account updates that are briefly slot-inconsistent no longer resync and emit `gap` when the remaining accounts arrive within the settle window.

### Removed

- `VAULT_ENCODING` and automatic log and tick files `logs/app.log` and `logs/poolTicks.log`.
- Legacy CommonJS scripts (`app.js`, `inspectAccount.js`, `tools/decodePool.js`, `tools/priceFromPool.js`) and `lib/` modules.
- Vendored third-party documentation under `docs/`.
- Private package release workflow and legacy branding references.

[Unreleased]: https://github.com/HumbleDigital/Tadpole/commits/main
