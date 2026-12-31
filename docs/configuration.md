# Configuration

Tadpole validates all configuration at startup in `src/config.ts`. Invalid addresses, malformed URLs, out-of-range limits, or unknown options fail immediately with an error before any network call runs.

## Precedence

Settings resolve in this order, from highest priority to lowest:

1. CLI flags.
2. Environment variables.
3. Optional JSON config file.
4. Built-in defaults.

## Endpoints and credentials

Core commands default to Solana's public mainnet RPC endpoint, `https://api.mainnet-beta.solana.com`, and require no API key.

Custom primary and fallback RPC URLs and any API keys must come from environment variables only. CLI flags and the JSON config file reject those values.

| Setting           | Environment variable              | Default                               | Notes                                                                                                                                 |
| ----------------- | --------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Primary RPC URL   | `TADPOLE_RPC_URL`, then `RPC_URL` | `https://api.mainnet-beta.solana.com` | Tadpole uses `RPC_URL` when `TADPOLE_RPC_URL` is not set.                                                                             |
| Fallback RPC URL  | `TADPOLE_RPC_FALLBACK_URL`        | Unset                                 | Optional secondary provider for failover.                                                                                             |
| Discovery API key | `SOLANATRACKER_DATA_API_KEY`      | Unset                                 | Optional. Used only by `tadpole discover <mint>`. Core commands never load the SolanaTracker client. See [discover](cli.md#discover). |

### Credential redaction

Some RPC providers embed API keys in the query string or path of the endpoint URL. Tadpole redacts credentials embedded in endpoint URLs in logs, errors, ticks, events, and recordings.

## Runtime settings

The table below lists every configuration setting. Reconnect config file keys are written in dotted form, such as `reconnect.maxAttempts`.

| Setting                 | Environment variable                 | Flag                                      | Config file key            | Default                                    |
| ----------------------- | ------------------------------------ | ----------------------------------------- | -------------------------- | ------------------------------------------ |
| Primary RPC URL         | `TADPOLE_RPC_URL`, then `RPC_URL`    | none                                      | none                       | `https://api.mainnet-beta.solana.com`      |
| Fallback RPC URL        | `TADPOLE_RPC_FALLBACK_URL`           | none                                      | none                       | unset                                      |
| SolanaTracker API key   | `SOLANATRACKER_DATA_API_KEY`         | none                                      | none                       | unset                                      |
| Config file path        | `TADPOLE_CONFIG`                     | `--config`                                | none                       | `tadpole.config.json` when the file exists |
| Pools                   | `TADPOLE_POOLS`                      | `--pool`, `--pools`                       | `pools`                    | empty list                                 |
| Base mint               | `TADPOLE_BASE_MINT`                  | `--base-mint`                             | `baseMint`                 | unset                                      |
| Quote mint              | `TADPOLE_QUOTE_MINT`                 | `--quote-mint`                            | `quoteMint`                | unset                                      |
| Commitment              | `TADPOLE_COMMITMENT`                 | `--commitment`                            | `commitment`               | `confirmed`                                |
| Candle intervals        | `TADPOLE_CANDLE_INTERVALS`           | `--candle-interval`, `--candle-intervals` | `candleIntervals`          | `1m`                                       |
| Subscription limit      | `TADPOLE_SUBSCRIPTION_LIMIT`         | `--subscription-limit`                    | `subscriptionLimit`        | `32`                                       |
| Settle window           | `TADPOLE_SETTLE_MS`                  | `--settle-ms`                             | `settleMs`                 | `400`                                      |
| Reconnect max attempts  | `TADPOLE_RECONNECT_MAX_ATTEMPTS`     | `--reconnect-max-attempts`                | `reconnect.maxAttempts`    | `5`                                        |
| Reconnect initial delay | `TADPOLE_RECONNECT_INITIAL_DELAY_MS` | `--reconnect-initial-delay-ms`            | `reconnect.initialDelayMs` | `250`                                      |
| Reconnect max delay     | `TADPOLE_RECONNECT_MAX_DELAY_MS`     | `--reconnect-max-delay-ms`                | `reconnect.maxDelayMs`     | `8000`                                     |
| Reconnect jitter ratio  | `TADPOLE_RECONNECT_JITTER_RATIO`     | `--reconnect-jitter-ratio`                | `reconnect.jitterRatio`    | `0.2`                                      |
| Failover threshold      | `TADPOLE_RECONNECT_FAILOVER_AFTER`   | `--reconnect-failover-after`              | `reconnect.failoverAfter`  | `3`                                        |
| Log level               | `TADPOLE_LOG_LEVEL`                  | `--log-level`                             | `logLevel`                 | `info`                                     |
| Output format           | `TADPOLE_OUTPUT_FORMAT`              | `--json`, `--format`, `--output-format`   | `outputFormat`             | `auto`                                     |

Only `tadpole discover <mint>` reads `SOLANATRACKER_DATA_API_KEY`. `src/config.ts` reads all other environment variables in this table.

## Output format

`outputFormat` accepts `auto`, `ndjson`, or `text`. The default is `auto`.

- `auto` writes human-readable text when stdout is a terminal and newline-delimited JSON (NDJSON) when stdout is not a terminal.
- `ndjson` always writes NDJSON.
- `text` writes human-readable text, even when stdout is a pipe.

An explicit format takes precedence over terminal detection. `--json` sets the format to `ndjson`. `--json` is a CLI flag, so it takes precedence over an explicit `outputFormat: text` in `TADPOLE_OUTPUT_FORMAT` or the JSON config file. Passing `--json` together with `--format text`, `--format auto`, `--output-format text`, or `--output-format auto` fails at startup with a configuration error (`Invalid output format: --json conflicts with --format`). Passing `--json` with `--format ndjson` selects `ndjson`.

## List syntax

`TADPOLE_POOLS` and `TADPOLE_CANDLE_INTERVALS` are comma-separated lists. Tadpole trims whitespace around each entry. An empty entry is a usage error. `--pools` and `--candle-intervals` use the same syntax, for example `--candle-intervals 1m,5m`.

The JSON config file keys `pools` and `candleIntervals` accept a comma-separated string or a JSON string array. Tadpole trims array entries, and an empty array entry is a usage error.

## JSON config file

Tadpole reads `tadpole.config.json` in the working directory if that file exists. Use `--config <path>` or `TADPOLE_CONFIG` to select another path. The file must be a JSON object containing the config file keys in the table above.

Do not place RPC URLs or API keys in the JSON config file. Tadpole rejects the keys `rpcUrl`, `rpc`, and `fallbackRpcUrl`. Keep all endpoints and keys in environment variables.

## Validation

- Pool addresses, base mint, and quote mint must be valid Solana addresses.
- RPC URLs must use `http` or `https`. Validation errors print the redacted URL.
- Commitment must be `processed`, `confirmed`, or `finalized`.
- Each candle interval must match `^[1-9][0-9]*(s|m|h|d)$`. At least one interval is required.
- The subscription limit is a positive integer up to 1024.
- The settle window is a non-negative integer up to 5000 milliseconds. `0` resyncs immediately when related accounts are slot-inconsistent. The default `400` is about one Solana slot, long enough for staggered same-slot account notifications to arrive and short enough that a related account left behind still resyncs promptly.
- Reconnect max attempts is a positive integer up to 32.
- Reconnect initial delay and max delay are positive integers. The max delay must be greater than or equal to the initial delay.
- Reconnect jitter ratio is a number from 0 to 1, inclusive.
- The failover threshold is a positive integer up to 32.
- Log level must be `error`, `warn`, `info`, or `debug`.
- Output format must be `auto`, `ndjson`, or `text`.
