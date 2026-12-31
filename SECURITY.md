# Security policy

Tadpole is maintained by Humble Digital LLC.

## Reporting a vulnerability

Do not open a public GitHub issue for security findings.

Report a vulnerability privately in either of these ways:

- Open a private report through [GitHub Security Advisories](https://github.com/HumbleDigital/Tadpole/security/advisories/new).
- Send an email to `humbledigital+security@mail.grokbot.com`.

Include the following details when available:

- A clear description of the issue and its impact.
- Steps to reproduce or a minimal fixture.
- The affected commit SHA or version.
- Relevant logs with any endpoint credentials removed.

## Scope and threat model

Tadpole is a read-only CLI and TypeScript library. It holds no wallet, uses no private keys, and never signs or sends transactions.

Reports in these areas are in scope:

- **Credential redaction.** Leakage of API keys or credentials embedded in RPC URLs into logs, errors, recordings, or `PoolTick` output.
- **RPC and WebSocket handling.** Denial of service, unbounded memory growth, or unsafe response handling from untrusted or malformed RPC payloads.
- **On-chain account decoding.** Crashes, integer overflows, or mis-parsed state from truncated, malformed, or spoofed account data.
- **Supply chain.** Vulnerable dependencies, lockfile tampering, or license compliance bypasses.

## Response expectations

- We aim to acknowledge security reports within 48 hours.
- Fix timelines depend on severity and maintainer bandwidth.
- No bug bounty program is offered.

## Responsible disclosure

Give us a reasonable window to investigate and publish a fix before disclosing a finding publicly.
