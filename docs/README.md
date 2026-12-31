<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Docs

- [Architecture](architecture.md) describes the module pipeline, synchronization model, reconnect, and failover.
- [Configuration](configuration.md) lists precedence rules, environment variables, JSON config, and credential redaction.
- [CLI reference](cli.md) lists commands, flags, output streams, and recording and replay.
- [Library usage](library.md) shows how to import and run Tadpole from TypeScript.
- [Venues and pricing](venues-and-pricing.md) lists the supported venue families and how each is priced.
- [Output schema](output-schema.md) documents `PoolTick` fields and lifecycle events.
- [Adding a venue](adding-a-venue.md) describes how to implement and test a new venue adapter.
- [Troubleshooting](troubleshooting.md) covers common startup, decoding, and streaming errors.
- [Public RPC limits](public-rpc-limits.md) covers rate limits, connection caps, and custom endpoints.
- [Migrating from 1.x](migrating-from-1x.md) lists breaking changes from the 1.x JavaScript proof of concept.
- [CLI contract](cli-contract.md) is the reference contract for commands, flags, exit codes, and config.
- [Migration notes](migration.md) are the reference mapping from the 1.x scripts to Tadpole 2.0.
