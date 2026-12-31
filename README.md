<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Tadpole

Read-only CLI that decodes Solana pool accounts and streams pool ticks. Tadpole does not sign transactions, load wallets, or hold keys.

[![CI](https://github.com/HumbleDigital/Tadpole/actions/workflows/ci.yml/badge.svg)](https://github.com/HumbleDigital/Tadpole/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Node.js >=24](https://img.shields.io/badge/node-%3E%3D24.0.0-brightgreen.svg)](package.json)

## Demo

`tadpole demo` replays a built-in fixture. It needs no RPC URL and no API key.

```bash
node dist/cli.js demo
```

## Why it exists

Tadpole reads Solana pool accounts and prints decoded state, snapshots, and ticks. It is for developers who need that pool data without signing transactions or holding keys.

Live commands read an RPC URL from `TADPOLE_RPC_URL` or `RPC_URL`. The default is public mainnet. Optional `tadpole discover` needs `SOLANATRACKER_DATA_API_KEY`.

Maintained by Humble Digital LLC as an open-source example of its Solana data engineering.

## Quickstart

Install Node.js 24 or newer.

```bash
git clone https://github.com/HumbleDigital/Tadpole.git
cd Tadpole
npm ci
npm run build
npm link
node dist/cli.js --help
node dist/cli.js demo
```

Without `npm link`, run the same CLI with `node dist/cli.js`. The package is unpublished. `npx tadpole` resolves to an unrelated registry package while Tadpole is unpublished.

## Features

- `decode` and `inspect` read Raydium AMM v4, CPMM, CLMM, and LaunchLab, Meteora DLMM, DAMM v2, and dynamic bonding curve, Pump.fun bonding curve, and Pump AMM accounts.
- `snapshot` prints one pool tick. `watch` streams pool ticks.
- `watch` emits price candles built from observed ticks.
- `watch --record <file>` writes a recording. `watch --replay <file>` and `demo` replay a recording.
- Optional `discover <mint>` lists pools for a mint when `SOLANATRACKER_DATA_API_KEY` is set. [Sign up for SolanaTracker](https://www.solanatracker.io/r/mrmhjjzx). This is David Carolan's referral link.

## Documentation

- [Docs index](docs/README.md) lists the files in `docs/`.
- [CLI contract](docs/cli-contract.md) lists commands, flags, exit codes, and config.
- [Migration notes](docs/migration.md) map the 1.x scripts to Tadpole 2.0.
- [`.env.sample`](.env.sample) lists environment variables.
- [CHANGELOG.md](CHANGELOG.md) records notable changes.

## Community

- Questions, ideas, and show-and-tell: [Tadpole Discussions](https://github.com/HumbleDigital/Tadpole/discussions)
- Across all Humble Digital tools: [Humble Digital Discussions](https://github.com/orgs/HumbleDigital/discussions)
- Bug reports and scoped feature requests: [GitHub Issues](https://github.com/HumbleDigital/Tadpole/issues)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local checks, PR expectations, and Apache-2.0 headers.

## Security

See [SECURITY.md](SECURITY.md). Report vulnerabilities privately to `humbledigital+security@mail.grokbot.com`.

## License

Apache-2.0. Copyright Humble Digital LLC. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

---

Maintained by [Humble Digital LLC](https://humbledigital.net).
