<p align="left">
  <a href="https://humbledigital.net">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/humbledigital-wordmark-white-transparent.png" />
      <source media="(prefers-color-scheme: light)" srcset="docs/assets/humbledigital-wordmark-dark-transparent.png" />
      <img alt="Humble Digital" src="docs/assets/humbledigital-wordmark-dark-transparent.png" width="220" />
    </picture>
  </a>
</p>

# Tadpole

Stream Solana liquidity-pool state into spot prices, candles, and pool health events. Read-only, standard RPC, no wallet.

[![CI](https://github.com/HumbleDigital/Tadpole/actions/workflows/ci.yml/badge.svg)](https://github.com/HumbleDigital/Tadpole/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Node.js >=24](https://img.shields.io/badge/node-%3E%3D24.0.0-brightgreen.svg)](package.json)

![Tadpole terminal demo](docs/assets/tadpole-demo.svg)

## Why it exists

Solana liquidity pools use different account layouts and pricing rules across venues. Tadpole gives developers working with Solana pool data a single CLI and TypeScript library that streams pool state over standard RPC WebSockets and derives spot prices, candles, and pool health events. It runs offline as a demo and against any standard Solana RPC without a vendor account.

Tadpole is strictly read-only. It needs no wallet, holds no private keys, and never signs or sends transactions.

Maintained by Humble Digital LLC as an open-source example of its Solana data engineering.

## Quickstart

Tadpole is the `@humbledigital/tadpole` package, which provides the `tadpole` binary. The package is unpublished, so clone and build the repository from source as shown below. Tadpole requires Node.js 24 or later (`engines.node` is `>=24.0.0`). No wallet is needed, and core commands need no vendor API key.

### 1. Clone and build

```bash
git clone https://github.com/HumbleDigital/Tadpole.git
cd Tadpole
npm ci
npm run build
npm link
```

After `npm link`, run `tadpole <command>` (or `npm run demo` for the NDJSON demo). Without `npm link`, run `node dist/cli.js <command>`. The package is unpublished. `npx tadpole` resolves to an unrelated registry package while Tadpole is unpublished.

### 2. Run the offline demo

Run the bundled replay with no environment variables or network access. It streams fixture data through the full pipeline, including multiple pools, a simulated disconnect and recovery, ticks, and candles.

```bash
tadpole demo
```

### 3. Take a live snapshot

Fetch the latest on-chain state for a pool address over standard Solana RPC. Tadpole detects the venue from the pool account's owner program.

```bash
tadpole snapshot <pool>
```

### 4. Watch multiple pools

Stream live updates across one or more pools over a shared WebSocket connection.

```bash
tadpole watch <pool1> <pool2>
```

The default output format is `auto`, which prints human-readable text when stdout is a terminal and newline-delimited JSON (NDJSON) when stdout is not a terminal. An explicit format takes precedence over terminal detection. Set it with `--json`, `--format`, `--output-format`, `TADPOLE_OUTPUT_FORMAT`, or the `outputFormat` config key. `--json` selects NDJSON. If you select `text`, Tadpole writes text even when stdout is a pipe. Logs always go to stderr. You can also use `--json` with `tadpole decode` and `tadpole inspect`.

```bash
tadpole watch <pool1> <pool2> --json
```

## Features

- **Standard Solana RPC and synchronized state.** Core commands default to Solana's public mainnet endpoint and support custom primary and fallback RPC endpoints through environment variables. Tadpole shares one WebSocket connection per provider, buffers updates during initial snapshots and reconnects, drops out-of-order updates, and emits prices only from consistent state.
- **Nine Solana venue families.** Auto-detects Raydium AMM v4, Raydium CPMM, Raydium CLMM, Raydium LaunchLab, Meteora DLMM, Meteora DAMM v2, Meteora dynamic bonding curves, Pump.fun bonding curves, and Pump AMM. Supports SPL Token and Token-2022 accounts.
- **Metrics and health events.** Produces versioned `PoolTick` records with spot price, raw integer reserves, pool health, rolling net and absolute quote-reserve changes over 60 seconds, and constant-product price-impact estimates. Emits separate events with open, high, low, and close price candles, plus `stale`, `gap`, `closed`, `migrated`, `error`, and `providerSwitch` events.
- **Offline demo and replay.** Includes `tadpole demo` for offline verification plus optional raw event recording and `tadpole watch --replay <file>`.
- **Optional pool discovery.** Lists pools for a token mint with `tadpole discover <mint>` when you supply your own SolanaTracker API key. Core commands never load that client or require a key.

  Need a key? [Sign up for SolanaTracker](https://www.solanatracker.io/r/mrmhjjzx). This is David Carolan's referral link.

- **CLI and TypeScript library.** Run `tadpole` from the terminal or import the strict TypeScript ESM library from `@humbledigital/tadpole` (`dist/index.js`, with subpath exports in `package.json`).

## Documentation

- [Architecture](docs/architecture.md): module pipeline, synchronization model, reconnect, and failover.
- [Configuration](docs/configuration.md): precedence rules, environment variables, JSON config, and credential redaction.
- [CLI reference](docs/cli.md): commands, flags, output streams, and recording/replay.
- [Library usage](docs/library.md): importing and running Tadpole from TypeScript.
- [Venues and pricing](docs/venues-and-pricing.md): the nine supported venue families and how each is priced.
- [Output schema](docs/output-schema.md): `PoolTick` fields and `candle`, `stale`, `gap`, `closed`, `migrated`, `error`, and `providerSwitch` events.
- [Adding a venue](docs/adding-a-venue.md): implementing and testing a new venue adapter.
- [Troubleshooting](docs/troubleshooting.md): common startup, decoding, and streaming errors.
- [Public RPC limits](docs/public-rpc-limits.md): rate limits, connection caps, and when to configure custom endpoints.
- [Migrating from 1.x](docs/migrating-from-1x.md): breaking changes from the 1.x JavaScript proof of concept.

## Community

- Questions, ideas, and show-and-tell: [Tadpole Discussions](https://github.com/HumbleDigital/Tadpole/discussions)
- Across all Humble Digital tools: [Humble Digital Discussions](https://github.com/orgs/HumbleDigital/discussions)
- Bug reports and scoped feature requests: [GitHub Issues](https://github.com/HumbleDigital/Tadpole/issues)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local checks, PR expectations, test coverage requirements, and Apache-2.0 header rules.

## Security

See [SECURITY.md](SECURITY.md). Report security issues privately through [GitHub Security Advisories](https://github.com/HumbleDigital/Tadpole/security/advisories/new) or to `humbledigital+security@mail.grokbot.com`.

## License

Apache-2.0. Copyright Humble Digital LLC. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

---

Maintained by [Humble Digital LLC](https://humbledigital.net).
