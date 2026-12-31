# Tadpole

Read-only CLI and library that decodes Solana pool accounts and streams pool ticks. Tadpole does not sign transactions or hold keys.

[![CI](https://github.com/HumbleDigital/Tadpole/actions/workflows/ci.yml/badge.svg)](https://github.com/HumbleDigital/Tadpole/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Node.js >=24](https://img.shields.io/badge/node-%3E%3D24.0.0-brightgreen.svg)](package.json)

## Requirements

- Node.js 24 LTS and npm
- An RPC URL in `TADPOLE_RPC_URL` or `RPC_URL`. The default is public mainnet.

Optional `tadpole discover` uses the SolanaTracker Data API and needs `SOLANATRACKER_DATA_API_KEY`. [Sign up for SolanaTracker](https://www.solanatracker.io/r/mrmhjjzx). This is David Carolan's referral link.

## Setup

```bash
npm ci
npm run build
```

Environment variables are listed in `.env.sample`. Tadpole reads the process environment. It does not load `.env` on its own.

## Commands

- `node dist/cli.js demo`
- `node dist/cli.js snapshot <pool>`
- `node dist/cli.js watch <pool...>`
- `node dist/cli.js decode [<pool>]`
- `node dist/cli.js inspect [<account>]`
- `node dist/cli.js discover <mint>` (optional)

The CLI contract is in `docs/cli-contract.md`. Migration notes are in `docs/migration.md`.

## Testing

```bash
npm test
```

---

Maintained by [Humble Digital LLC](https://humbledigital.net).
