# Contributing to Tadpole

Tadpole is an open-source, read-only Solana pool streaming CLI and TypeScript library maintained by Humble Digital LLC under the Apache-2.0 license. The package is `@humbledigital/tadpole`, and its binary is `tadpole`. The package is unpublished and built from source.

## Scope rules

Tadpole stays strictly read-only. Pull requests that add trading, swapping, order routing, transaction building, signing, wallet handling, execution logic, or trade signals are out of scope and will not be merged.

## Local setup

Requires Node.js 24 or later (`engines.node` is `>=24.0.0`) and npm.

```bash
git clone https://github.com/HumbleDigital/Tadpole.git
cd Tadpole
npm ci
```

## Checks before opening a pull request

Run the full check suite locally before submitting a pull request:

```bash
npm run check:licenses
npm run format:check
npm run lint
npm run typecheck
npm run build
npm test
npm run demo
```

`npm test` runs Vitest with v8 coverage (`vitest run --coverage`), and `npm run demo` runs `node dist/cli.js demo --json`.

GitHub Actions runs these checks on Linux and macOS across supported Node.js LTS versions with read-only default permissions and no repository secrets.

### Pull requests

- Open small pull requests against `main`, with one logical change per pull request.
- Update the `[Unreleased]` section of [CHANGELOG.md](CHANGELOG.md) for notable changes.
- For questions and ideas, use [Tadpole Discussions](https://github.com/HumbleDigital/Tadpole/discussions) or [Humble Digital Discussions](https://github.com/orgs/HumbleDigital/discussions).
- We aim to triage Discussions and Issues within 3 business days and review pull requests within 5 business days.

### Coverage requirements

Unit and deterministic tests must maintain at least 80% line coverage and 70% branch coverage across `src/`, excluding only the thin executable entry point.

### Venue adapter changes

When adding or modifying a venue adapter under `src/venues/`, follow [docs/adding-a-venue.md](docs/adding-a-venue.md). Every venue requires unit tests with public or synthetic account fixtures covering both token orientations, different decimals, wrong owner programs, and truncated account data.

## License and notices

- All new and modified source files must include the Apache-2.0 license header (`SPDX-License-Identifier: Apache-2.0`) with copyright Humble Digital LLC.
- CI checks dependency licenses against an allowlist and fails on missing, unknown, or disallowed licenses.
- If you add a third-party IDL or account fixture, record its source and redistribution terms and update `THIRD_PARTY_NOTICES` at the repository root.
- CI scans every pull request for secrets. Never commit API keys, private RPC URLs, or credentials.

## Reporting security issues

Do not open a public pull request or issue for security vulnerabilities. Follow [SECURITY.md](SECURITY.md) to open a private report through [GitHub Security Advisories](https://github.com/HumbleDigital/Tadpole/security/advisories/new) or email `humbledigital+security@mail.grokbot.com`.
