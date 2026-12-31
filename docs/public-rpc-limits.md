# Public RPC limits

Tadpole defaults to Solana's public mainnet RPC endpoint so you can run `tadpole snapshot` and `tadpole watch` without creating a vendor account.

## Practical limits of public mainnet RPC

Solana's public mainnet endpoint is shared across all public callers and enforces strict HTTP and WebSocket limits:

- **HTTP rate limits (HTTP 429):** Bursting `getMultipleAccounts` calls during startup, reconnects, or multi-pool snapshots can trigger rate-limit responses.
- **WebSocket connection and subscription caps:** Public nodes limit how many concurrent account subscriptions one client can hold and may close connections under load.
- **Notification lag or silent stalls:** During high network activity, public WebSockets can drop updates or go half-open without sending a clean close frame.

## How Tadpole mitigates these limits

- **Shared WebSocket connection.** Tadpole opens one shared WebSocket connection per provider across all watched pools.
- **Account deduplication.** When multiple pools reference the same account, Tadpole maintains one subscription and shares updates.
- **Configurable subscription limit.** Enforces a cap so the process does not exceed your provider's allowed subscription count. Set it with `--subscription-limit` or `TADPOLE_SUBSCRIPTION_LIMIT`. The default is 32 and the maximum is 1024.
- **Retries with backoff and jitter.** Transient HTTP read errors retry with capped exponential backoff and jitter while honoring rate-limit responses.
- **Half-open detection and central resync.** Slot notifications and periodic client pings detect stalled streams, reconnect once centrally, and run a consistent `getMultipleAccounts` resync before resuming ticks.
- **Optional fallback failover.** If you configure a fallback RPC provider with `TADPOLE_RPC_FALLBACK_URL`, Tadpole switches both reads and streams to the fallback after repeated primary failures and emits a `providerSwitch` event.

## When to use a custom RPC provider

Use the public mainnet default for quick checks, single-pool snapshots, and short tests. Configure a custom primary RPC endpoint (and an optional fallback endpoint) via environment variables when:

- Watching several pools continuously.
- Running long-lived processes where `gap` events or HTTP 429 retries disrupt your consumer.
- Tracking high-activity pools that generate rapid vault updates.

For offline testing without any RPC traffic, use `tadpole demo` or `tadpole watch --replay <file>`.
