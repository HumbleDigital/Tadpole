<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Security Policy

## Reporting a vulnerability

Do not open a public GitHub issue for a security report.

Report privately through [GitHub Security Advisories](https://github.com/HumbleDigital/Tadpole/security/advisories/new) or by email to `humbledigital+security@mail.grokbot.com`.

Include a description of the issue, steps to reproduce it, the affected version or commit, and any relevant logs.

The maintainers aim to acknowledge a report within 48 hours.

## Threat model

Tadpole is a read-only Solana pool data tool. It does not sign transactions, load wallets, or hold private keys.

RPC URLs come from `TADPOLE_RPC_URL`, then `RPC_URL`. The optional SolanaTracker key comes from `SOLANATRACKER_DATA_API_KEY`. Tadpole redacts credentials in those values from logs, errors, ticks, events, and recordings.

Tadpole reads the process environment. It does not load `.env` on its own.

## Scope

Reports about credential leaks, redaction failures, unexpected network writes, and supply-chain risks are in scope.

No bug bounty is offered.
