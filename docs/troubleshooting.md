# Troubleshooting

Common errors when running Tadpole and how to resolve them.

## Startup configuration errors

Tadpole validates all inputs at startup and exits before opening any network connection.

- **Invalid pool or mint address:** Confirm the address is a valid base58 Solana public key.
- **Invalid RPC URL:** Confirm the RPC URL uses `http://` or `https://`. Validation errors print the redacted URL.
- **RPC URL or API key rejected in config file:** Move custom primary and fallback RPC URLs and any API keys to environment variables. CLI flags and the JSON config file reject those values. In the JSON config file, Tadpole rejects `rpcUrl`, `rpc`, and `fallbackRpcUrl`.
- **Invalid subscription limit or reconnect setting:** `--subscription-limit` (`TADPOLE_SUBSCRIPTION_LIMIT`) must be a positive integer up to 1024. See [configuration validation](configuration.md#validation) for the bounds on reconnect settings and other values.
- **Invalid list value:** An empty entry in a comma-separated list is a usage error. Separate values in `TADPOLE_POOLS` and `TADPOLE_CANDLE_INTERVALS` with commas and remove any extra commas.

## Decoding and venue errors

- **Invalid discriminator or truncated data:** The address may be a token mint, wallet, or vault account rather than a pool state account. Pass the pool state account address to `snapshot`, `watch`, or `decode`.
- **Missing mint for a Pump.fun bonding curve:** Pump.fun bonding curve accounts do not store the base mint. Pass `--base-mint <mint>` or `--quote-mint <mint>` to `tadpole decode` or `tadpole inspect`.

## Error events

An `error` event reports a pool-level failure. Read its `reason` and `message` fields.

| Reason                | Meaning                                                                                                                                                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `decimalsUnavailable` | Tadpole could not read the base or quote mint decimals from chain. Tadpole reads SPL Token and Token-2022 mint accounts. This pool emits no ticks, and other pools continue. `tadpole decode` and `tadpole inspect` fail with exit code `4` if they cannot resolve decimals. |
| `decodeFailed`        | Tadpole could not decode the pool or a related account.                                                                                                                                                                                                                      |
| `unsupportedVenue`    | The pool owner is not a supported venue. See [venues and pricing](venues-and-pricing.md) for supported venues.                                                                                                                                                               |
| `accountClosed`       | The pool account or a required related account is closed.                                                                                                                                                                                                                    |

## Streaming, `stale`, and `gap` events

- **Frequent `stale` events:** An open pool is `stale` when `stalenessMs` is greater than 12000 milliseconds (12 seconds). At 12 seconds or less, an open pool is `fresh`. The event's `stalenessMs` field contains the value that crossed this threshold. The contract defines no setting to change the 12 second threshold.
- **Frequent `gap` events or reconnects:** Public RPC WebSockets often drop idle or busy connections. Configure a dedicated primary RPC endpoint and an optional fallback endpoint via environment variables. See [docs/public-rpc-limits.md](public-rpc-limits.md). Related accounts for one pool can also arrive as separate notifications for the same slot. Tadpole holds a slot-inconsistent set for `settleMs` (default 400) before treating that as a gap.
- **Subscription limit reached:** Watching many pools increases the number of subscribed accounts (pool state plus vaults). Raise the limit with `--subscription-limit`, `TADPOLE_SUBSCRIPTION_LIMIT`, or the `subscriptionLimit` config key if your RPC provider allows it. The default is 32 and the maximum is 1024. You can also watch fewer pools in one process.

## `closed` and `migrated` events

- **`closed` event:** The pool or a required vault account was closed on chain. Tadpole stops pricing that pool and keeps watching any remaining pools.
- **`migrated` event:** A Pump.fun bonding curve completed. Tadpole stops pricing the completed curve account. If the event's `toPool` field contains a destination address, watch that address to continue tracking the token. This field may be `null`.

## Optional `discover` command errors

- **Missing API key:** `tadpole discover <mint>` requires your own SolanaTracker API key in the `SOLANATRACKER_DATA_API_KEY` environment variable. Core commands (`demo`, `snapshot`, `watch`, `decode`, `inspect`) do not require this key. See [discover](cli.md#discover).

## Inspecting verbose logs

Set `--log-level debug` or `TADPOLE_LOG_LEVEL=debug` for more detailed logs on stderr. The default is `info`. Credentials embedded in RPC URLs remain redacted in debug logs.

## Logs and output files

Where are my logs? They always go to stderr, and the files in `logs/` no longer exist. The default output format is `auto`, which prints human-readable text when stdout is a terminal and newline-delimited JSON (NDJSON) when stdout is not a terminal. An explicit format takes precedence over terminal detection. Set it with `--json`, `--format`, `--output-format`, `TADPOLE_OUTPUT_FORMAT`, or the `outputFormat` config key. `--json` selects NDJSON. If you select `text`, Tadpole writes text even when stdout is a pipe.

To save stdout and stderr separately, run:

```bash
tadpole watch <pool> > ticks.ndjson 2> tadpole.log
```

With the default `auto` output format, redirecting stdout gives NDJSON, so `ticks.ndjson` contains NDJSON without needing `--json`. The same command writes logs to `tadpole.log`. If an explicit `text` format is set, redirected stdout still contains text. `--json` sets the format to NDJSON and, as a CLI flag, takes precedence over `text` set in `TADPOLE_OUTPUT_FORMAT` or the JSON config file. To record raw stream events for replay, pass `--record <file>` to `tadpole watch`.
