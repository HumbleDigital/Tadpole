# Architecture

Tadpole is a read-only streaming pipeline that converts raw Solana account updates into consistent `PoolTick` records and health events.

## Pipeline overview

```mermaid
flowchart LR
  P1[Primary Solana RPC<br/>HTTP + WebSocket] --> RPC
  P2[Optional Fallback RPC<br/>HTTP + WebSocket] --> RPC
  CFG[Config<br/>src/config.ts] --> RPC
  CFG --> SUB
  CFG --> MET

  subgraph Core["Tadpole Core"]
    RPC[RPC Layer<br/>src/rpc/] --> SUB[Subscription Manager<br/>src/subscriptions.ts]
    RPC --> SYNC[Synchronized Pool State<br/>src/poolStream.ts]
    SUB --> SYNC
    VEN[Venue Adapters<br/>src/venues/] --> SYNC
    SYNC --> MET[Metrics & Events<br/>src/metrics.ts]
  end

  MET --> CLI[CLI Output<br/>src/cli.ts<br/>Terminal or NDJSON]
  MET --> LIB[Library API<br/>src/index.ts]
  DISC[Optional Discovery<br/>discover command] -.-> CLI
```

## Modules

- **Configuration (`src/config.ts`).** Validates all inputs at startup and applies strict precedence: CLI flags, environment variables, optional JSON config file, then defaults. Keeps custom RPC URLs and API keys restricted to environment variables.
- **RPC layer (`src/rpc/`).** Provides a single read-only typed interface over `@solana/kit` for HTTP reads and WebSocket account subscriptions. Supports a primary provider and one optional fallback. Retries transient read errors with capped exponential backoff and jitter, honors rate-limit responses, and switches both reads and streams to the fallback after repeated failures while emitting a switch event. Uses a new cancellation signal for each connection attempt.
- **Subscription manager (`src/subscriptions.ts`).** Watches multiple pools over one shared WebSocket connection per provider. Deduplicates subscriptions when two pools depend on the same account, enforces the configured subscription limit, and releases subscriptions when the last watcher exits. Detects errors, clean closes, and half-open connections using slot notifications and unconditional periodic client pings, then reconnects centrally and restores all active subscriptions.
- **Venue adapters (`src/venues/`).** Maps pool account owner program IDs to typed adapters. Each adapter validates the owner program and account discriminator, decodes on-chain state into a common `PoolState`, supports SPL Token and Token-2022 base accounts, and caches mint decimals read from chain. Decoding fails if mint decimals are unknown. Tadpole reads decimals from both SPL Token and Token-2022 mint accounts.
- **Synchronized pool state (`src/poolStream.ts`).** Coordinates subscription setup and snapshot reads so Tadpole never prices a pool from mixed old and new vault states.
- **Metrics and events (`src/metrics.ts`).** Pure calculations that emit `PoolTick` version `1` objects containing pool health, rolling quote-reserve changes over 60 seconds, and constant-product price-impact estimates. `candle` events carry open, high, low, and close prices built from pool state, not trades, and carry no traded volume. Other events are `stale`, `gap`, `closed`, `migrated`, `error`, and `providerSwitch`. A pool with unavailable mint decimals produces an `error` event and no ticks.
- **CLI and library entry points (`src/cli.ts`, `src/index.ts`).** Exposes the `tadpole` commands (`demo`, `snapshot`, `watch`, `decode`, `inspect`, and optional `discover`) and the programmatic TypeScript API.

## Synchronization model

Vault-based pools store base and quote reserves in separate token accounts. Reading them naively can combine an older reserve on one side with a newer reserve on the other side.

Tadpole prevents silent skew with a three-step resync sequence:

1. Subscribe to the pool's required accounts first and buffer incoming notifications.
2. Fetch all accounts for the pool together in one `getMultipleAccounts` call.
3. Apply only buffered updates newer than the snapshot slot and drop out-of-order updates.

Tadpole runs this same sequence on startup and again after every reconnect or provider failover. It emits a price only from a consistent pair or a consistent snapshot.

When a live related-account update leaves the pool slot-inconsistent, Tadpole holds the update for `settleMs` (default 400 milliseconds, about one slot) instead of resyncing immediately. If the remaining accounts arrive for a consistent slot within that window, Tadpole prices from the consistent set and emits no `gap`. If the accounts are still slot-inconsistent when the window closes, Tadpole resyncs and emits `gap`. A consistent update still prices immediately.

## Reconnect, failover, and shutdown

- If slot notifications stall or periodic client pings fail, the subscription manager treats the connection as half-open and triggers a single central reconnect.
- Repeated failures on the primary provider fail both HTTP reads and WebSocket subscriptions over to the configured fallback provider and emit a `providerSwitch` event.
- One bad or closed pool account emits an event and produces no price without interrupting other watched pools.
- On `SIGINT`, `SIGTERM`, or programmatic shutdown, Tadpole closes all active subscriptions and clears all timers cleanly.
