<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.0.0] - 2026-12-31

### Added

- `tadpole` CLI with `demo`, `snapshot`, `watch`, `decode`, `inspect`, and optional `discover`.
- Offline `tadpole demo` that replays a built-in fixture.
- Pool ticks, price candles, and freshness events on `snapshot` and `watch`.
- `watch --record <file>` and `watch --replay <file>`.
- Typed venue registry for Raydium AMM v4, CPMM, CLMM, and LaunchLab, Meteora DLMM, DAMM v2, and dynamic bonding curve, Pump.fun bonding curve, and Pump AMM.
- Redaction of RPC URL credentials and API keys in logs, errors, ticks, events, and recordings.

### Changed

- Package name is `@humbledigital/tadpole`. The package stays unpublished (`"private": true`).
- Runtime is Node.js `>=24.0.0` and ESM.
- Config precedence is CLI flags, then environment variables, then an optional JSON config file, then defaults.
- Custom RPC URLs and API keys come only from environment variables.
- Explicit `--json`, `--format`, or `--output-format` wins over TTY detection. Logs go to stderr.
- Exit codes are `0` success, `2` usage error, `3` RPC failure, and `4` decode failure.

### Removed

- Legacy scripts `app.js`, `inspectAccount.js`, `tools/decodePool.js`, and `tools/priceFromPool.js`.
- `VAULT_ENCODING`.
- `idl/manifest.json` and vendored IDL files.
- `logs/app.log` and `logs/poolTicks.log`.
- dotenv loading. Tadpole reads the process environment.
