<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Tadpole 2.0 CLI contract

This document is the CLI contract for Tadpole 2.0. The `tadpole` binary implements these commands.

## Package

- Package name: `@humbledigital/tadpole`
- Publish status: unpublished (`"private": true`)
- Binary name: `tadpole`
- `engines.node`: `>=24.0.0`

PR10 changes `package.json` to `"type": "module"`, version `2.0.0`, with `bin: { "tadpole": ... }`. The package stays private and unpublished. `engines.node` stays `>=24.0.0`.

## Commands

| Command                       | Purpose                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `tadpole demo`                | Run the built-in demonstration flow. Replays the built-in `--record` fixture.                                |
| `tadpole snapshot <pool>`     | Print one snapshot for a pool.                                                                               |
| `tadpole watch <pool...>`     | Stream pool ticks. Flags: `--json`, `--format`, `--replay <file>`, `--record <file>`.                        |
| `tadpole decode [<pool>]`     | Decode a pool account. Positional pool address, or `--data <base64>` with `--owner <program-id>`.            |
| `tadpole inspect [<account>]` | Inspect a raw account. Positional account address, or `--data <base64>` with `--owner <program-id>`.         |
| `tadpole discover <mint>`     | Optional. Requires a user-supplied SolanaTracker API key. Core commands never load the SolanaTracker client. |

## Exit codes

These codes apply to every command.

| Code | Meaning        |
| ---- | -------------- |
| `0`  | Success        |
| `2`  | Usage error    |
| `3`  | RPC failure    |
| `4`  | Decode failure |

A conflicting `--json` flag with `--format` or `--output-format` is a usage error and exits `2`.

A missing, truncated, or invalid `--record` / `--replay` file is a decode failure and exits `4`.

A closed stdout reader, a clean SIGINT or SIGTERM stop, and the end of `watch --replay` exit `0`.

## Output

An explicit output format always wins over TTY detection. Set it with `--json`, `--format`, `--output-format`, `TADPOLE_OUTPUT_FORMAT`, or the config file key `outputFormat`. `--json` is an alias for `--output-format ndjson` and for `--format ndjson`. When `--json` and an explicit `--format` or `--output-format` both appear with conflicting values, for example `--json --format text`, config resolution fails with a usage error. When they agree, for example `--json --format ndjson`, resolution succeeds. When the format is `text`, Tadpole writes text even if stdout is a pipe.

When no output format is set, Tadpole uses auto detection. Auto writes text when stdout is a TTY and NDJSON when stdout is not a TTY. Logs always go to stderr.

- Recording happens when `--record` is set.
- Tadpole 2.0 removes `VAULT_ENCODING`.
- Tadpole 2.0 removes the `logs/app.log` and `logs/poolTicks.log` files.
- Credentials in URLs are redacted in logs, errors, ticks, events, and recordings.

## Decode and inspect

`decode` maps the account owner program id to an adapter in the typed venue registry in `src/venues`. Tadpole 2.0 removes `idl/manifest.json`.

### Supported venues

| Venue                         | Venue id            | Program id                                     | Registry |
| ----------------------------- | ------------------- | ---------------------------------------------- | -------- |
| Raydium AMM v4                | `raydium-amm-v4`    | `675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8` | Yes      |
| Raydium CPMM                  | `raydium-cpmm`      | `CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C` | Yes      |
| Raydium CLMM                  | `raydium-clmm`      | `CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK` | Yes      |
| Raydium LaunchLab             | `raydium-launchlab` | `LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj`  | Yes      |
| Meteora DLMM                  | `meteora-dlmm`      | `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo`  | Yes      |
| Meteora DAMM v2               | `meteora-dyn-v2`    | `cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG`  | Yes      |
| Meteora dynamic bonding curve | `meteora-curve`     | `dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN`  | Yes      |
| Pump.fun bonding curve        | `pumpfun`           | `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P`  | Yes      |
| Pump AMM                      | `pump-amm`          | `pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA`  | Yes      |

`raydium-amm` is an alias of `raydium-amm-v4`.

Constant-product venues are `raydium-amm-v4`, `raydium-amm`, `raydium-cpmm`, and `pump-amm`. Other supported venues are not constant-product.

### Arguments

`tadpole decode` accepts these inputs.

- Positional pool address. Tadpole fetches the account over RPC, then decodes it.
- `--data <base64>` with `--owner <program-id>` for offline pool bytes. `--pool <address>` labels the result. Offline decode still reads related vaults and mint decimals over RPC.
- A pool address together with `--data` and `--owner`. Tadpole uses the supplied bytes and skips the pool account RPC fetch.

`tadpole inspect` accepts these inputs.

- Positional account address. Tadpole fetches the account over RPC.
- `--data <base64>` with `--owner <program-id>` for offline inspect. `--account <address>` labels the result when the caller has an address.

Shared flags for both commands:

- `--json` is an alias for `--output-format ndjson` and for `--format ndjson`.
- `--format <auto|ndjson|text>` and `--output-format <auto|ndjson|text>` set the output format.
- If `--json` and `--format` or `--output-format` disagree, Tadpole exits `2`. Matching `ndjson` values are allowed.
- `--base-mint <mint>` and `--quote-mint <mint>` set orientation.
- `--config <path>` selects the JSON config file.

Pump.fun bonding curve accounts do not store the base mint. `decode` and `inspect` of those accounts require `--base-mint` or `--quote-mint`. Other venues that omit a mint from the pool account use the same flags.

### Output shape

TTY output for `decode` prints labeled lines for venue, pool, owner, slot, base mint, quote mint, raw reserves, decimals, and `priceQuotePerBase`. TTY output for `inspect` prints labeled lines for address, owner, slot, lamports, executable, data length, and the decode result when the owner is a supported venue.

When the resolved output format is NDJSON, `decode` and `inspect` write one NDJSON object.

`decode` JSON fields:

- `version`: schema version `1`
- `venue`: venue id
- `pool`: pool address
- `owner`: owner program id
- `slot`: slot number, or `null` for offline decode
- `baseMint`, `quoteMint`: mint addresses
- `baseReserve`, `quoteReserve`: raw reserves as integer strings
- `baseDecimals`, `quoteDecimals`: mint decimals
- `priceQuotePerBase`: quote units per base unit, or `null` when the pool is complete
- `complete`: boolean

`inspect` JSON fields:

- `version`: schema version `1`
- `account`: account address, or `null` when only `--data` is supplied
- `owner`: owner program id
- `slot`: slot number, or `null` for offline inspect
- `lamports`: lamports as an integer string
- `executable`: boolean
- `dataLength`: byte length of the account data
- `decode`: the `decode` JSON object when the owner is a supported venue, otherwise `null`

Decimals come from the mint accounts on chain. Tadpole reads SPL Token and Token-2022 mint accounts. If decimals cannot be resolved, `decode` and `inspect` fail with decode failure. They do not emit null UI reserves.

## Configuration sources

Precedence is CLI flags, then environment variables, then an optional JSON config file, then defaults.

Custom primary RPC URL, fallback RPC URL, and API keys come only from environment variables. CLI flags and the JSON config file reject those values. The default RPC is Solana public mainnet (`https://api.mainnet-beta.solana.com`).

The optional JSON config file is `tadpole.config.json` in the working directory, unless `--config` or `TADPOLE_CONFIG` names another path.

### Environment variables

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

`--json` is an alias for `--output-format ndjson` and for `--format ndjson`. An explicit `text` or `ndjson` value always wins over TTY detection. A conflicting `--json` combination is a usage error.

`src/config.ts` reads every environment variable in this table except `SOLANATRACKER_DATA_API_KEY`. `discover` reads `SOLANATRACKER_DATA_API_KEY`. Core commands never load that client.

### List syntax

`TADPOLE_POOLS` and `TADPOLE_CANDLE_INTERVALS` are comma-separated lists. Tadpole trims whitespace around each entry. An empty entry is a usage error. `--pools` and `--candle-intervals` use the same syntax.

The config file keys `pools` and `candleIntervals` accept a comma-separated string or a JSON string array. Array entries are trimmed. An empty array entry is a usage error.

### Validation

- Pool addresses, base mint, and quote mint must be valid Solana addresses.
- RPC URLs must use `http` or `https`. Validation errors print the redacted URL.
- Commitment must be `processed`, `confirmed`, or `finalized`.
- Candle intervals match `^[1-9][0-9]*(s|m|h|d)$`. At least one interval is required.
- Subscription limit is a positive integer `<= 1024`.
- Settle window is a non-negative integer `<= 5000` milliseconds. Default `400`. `0` resyncs immediately on slot inconsistency.
- Reconnect max attempts is a positive integer `<= 32`.
- Reconnect initial delay and max delay are positive integers. Max delay must be `>=` initial delay.
- Reconnect jitter ratio is a number `>= 0` and `<= 1`.
- Failover threshold is a positive integer `<= 32`.
- Log level must be `error`, `warn`, `info`, or `debug`.
- Output format must be `auto`, `ndjson`, or `text`.
- The JSON config file must be a JSON object. RPC URL keys `rpcUrl`, `rpc`, and `fallbackRpcUrl` are rejected.

## PoolTick

`watch` and `snapshot` emit `PoolTick` schema version `1`. JSON writes `bigint` values as integer strings. A tick is emitted only when both mint decimals are known. UI reserves are never `null`.

| Field                        | Type                        | Unit                          | Nullability | Notes                                                                                           |
| ---------------------------- | --------------------------- | ----------------------------- | ----------- | ----------------------------------------------------------------------------------------------- |
| `version`                    | `1`                         | schema version                | required    | Always `1` for this contract.                                                                   |
| `tsMs`                       | number                      | milliseconds since Unix epoch | required    | Observation time.                                                                               |
| `slot`                       | number or `null`            | slot                          | nullable    | `null` when the source has no slot.                                                             |
| `venue`                      | venue id                    | identifier                    | required    | Registry venue id.                                                                              |
| `pool`                       | address                     | account                       | required    | Pool account.                                                                                   |
| `baseMint`                   | address                     | account                       | required    | Base mint after orientation.                                                                    |
| `quoteMint`                  | address                     | account                       | required    | Quote mint after orientation.                                                                   |
| `priceQuotePerBase`          | number or `null`            | quote units per base unit     | nullable    | Spot price. `null` when the pool cannot be priced.                                              |
| `baseReserve`                | bigint, JSON integer string | raw base units                | required    | Integer token amount before decimal scaling.                                                    |
| `quoteReserve`               | bigint, JSON integer string | raw quote units               | required    | Integer token amount before decimal scaling.                                                    |
| `baseDecimals`               | number                      | decimal places                | required    | Base mint decimals from the mint account.                                                       |
| `quoteDecimals`              | number                      | decimal places                | required    | Quote mint decimals from the mint account.                                                      |
| `baseReserveUi`              | number                      | base UI units                 | required    | `baseReserve / 10^baseDecimals`.                                                                |
| `quoteReserveUi`             | number                      | quote UI units                | required    | `quoteReserve / 10^quoteDecimals`.                                                              |
| `stalenessMs`                | number                      | milliseconds                  | required    | Freshness. Age of the observation at emit time.                                                 |
| `health`                     | string                      | label                         | required    | `"fresh"`, `"stale"`, or `"closed"`. See health rules below.                                    |
| `reserveChange`              | object or `null`            | raw units                     | nullable    | Reserve change since the previous tick. `null` on the first tick.                               |
| `quoteReserveChangeWindowMs` | number                      | milliseconds                  | required    | Stated rolling window. Always `60000`.                                                          |
| `quoteReserveChangeNet`      | number or `null`            | quote UI units                | nullable    | Signed quote-reserve change over the window. Reserve change, not volume. `null` until filled.   |
| `quoteReserveChangeAbs`      | number or `null`            | quote UI units                | nullable    | Absolute quote-reserve change over the window. Reserve change, not volume. `null` until filled. |
| `priceImpactCp`              | number or `null`            | fraction                      | nullable    | Constant-product price-impact estimate. `null` for non-CP venues. See rules below.              |

`reserveChange` fields:

| Field        | Type                        | Unit            | Notes                               |
| ------------ | --------------------------- | --------------- | ----------------------------------- |
| `kind`       | `'reserveChange'`           | label           | Identifies a reserve change.        |
| `baseDelta`  | bigint, JSON integer string | raw base units  | Signed change in the base reserve.  |
| `quoteDelta` | bigint, JSON integer string | raw quote units | Signed change in the quote reserve. |

### Rolling quote-reserve change

`quoteReserveChangeNet` is the quote UI reserve at the newest sample in the 60 second window minus the quote UI reserve at the oldest sample in that window. `quoteReserveChangeAbs` is the sum of absolute consecutive quote UI reserve changes in the same window. Both values measure reserve change. They are not traded volume. Both are `null` until the pool has been observed for the full 60000 millisecond window.

### Constant-product price impact

`priceImpactCp` estimates the relative price impact of a reference sale of base into quote on a constant-product pool. The reference trade size is 1 percent of the current base reserve, rounded down to a whole raw base unit, and at least 1 raw base unit when the base reserve is positive. The estimate uses the constant-product formula with no fee. The value is `(spotPrice - executionPrice) / spotPrice`, where both prices are quote units per base unit. The field is `null` when the venue is not constant-product, when the pool cannot be priced, or when either reserve is not positive.

### Health

- `"fresh"` when `stalenessMs` is less than or equal to `12000` and the pool account is open.
- `"stale"` when `stalenessMs` is greater than `12000` and the pool account is open.
- `"closed"` when the pool account is closed.

TTY tick lines include pool, venue, slot, `priceQuotePerBase`, UI reserves, `stalenessMs`, `health`, rolling quote-reserve change, `priceImpactCp` when present, and any `reserveChange`.

`PoolTick` carries no candle fields. Candles are a separate `candle` event.

## Events

Stdout event objects use `type` as the discriminator. Every event carries schema version, pool, venue, slot, and timestamp.

Common fields:

| Field     | Type               | Unit                          | Nullability | Notes                                                                         |
| --------- | ------------------ | ----------------------------- | ----------- | ----------------------------------------------------------------------------- |
| `version` | `1`                | schema version                | required    | Always `1` for this contract.                                                 |
| `type`    | string             | discriminator                 | required    | `stale`, `gap`, `closed`, `migrated`, `candle`, `error`, or `providerSwitch`. |
| `pool`    | address or `null`  | account                       | nullable    | `null` on a process-wide provider switch.                                     |
| `venue`   | venue id or `null` | identifier                    | nullable    | `null` on a process-wide provider switch, and when the venue is unknown.      |
| `slot`    | number or `null`   | slot                          | nullable    | `null` when the source has no slot.                                           |
| `tsMs`    | number             | milliseconds since Unix epoch | required    | Event time.                                                                   |

### `stale`

| Field         | Type   | Unit         | Notes                                        |
| ------------- | ------ | ------------ | -------------------------------------------- |
| `stalenessMs` | number | milliseconds | Freshness value that crossed the stale gate. |

The stale gate is `12000` milliseconds.

### `gap`

| Field      | Type                        | Unit | Notes                              |
| ---------- | --------------------------- | ---- | ---------------------------------- |
| `fromSlot` | bigint, JSON integer string | slot | Last slot observed before the gap. |
| `toSlot`   | bigint, JSON integer string | slot | First slot observed after the gap. |

### `closed`

| Field    | Type               | Unit | Notes                                            |
| -------- | ------------------ | ---- | ------------------------------------------------ |
| `reason` | string             | text | Why the pool closed.                             |
| `venue`  | venue id or `null` | id   | `null` when the pool owner cannot be identified. |

### `migrated`

| Field      | Type              | Unit    | Notes                                                                  |
| ---------- | ----------------- | ------- | ---------------------------------------------------------------------- |
| `fromPool` | address           | account | Pool that completed.                                                   |
| `toPool`   | address or `null` | account | Destination pool. `null` when the completed account does not store it. |
| `venue`    | venue id          | id      | Destination venue.                                                     |

`pool` on `migrated` equals `fromPool`.

### `candle`

Candles are price candles built from observed ticks. They are not traded-volume candles. Tadpole emits a `candle` event when a priced tick updates an interval. `open`, `high`, `low`, and `close` are `priceQuotePerBase` values in quote units per base unit.

| Field         | Type   | Unit                          | Nullability | Notes                                            |
| ------------- | ------ | ----------------------------- | ----------- | ------------------------------------------------ |
| `interval`    | string | candle interval               | required    | Configured interval such as `1m`.                |
| `open`        | number | quote units per base unit     | required    | First priced tick in the period.                 |
| `high`        | number | quote units per base unit     | required    | Highest priced tick in the period.               |
| `low`         | number | quote units per base unit     | required    | Lowest priced tick in the period.                |
| `close`       | number | quote units per base unit     | required    | Latest priced tick in the period.                |
| `startTsMs`   | number | milliseconds since Unix epoch | required    | Inclusive period start.                          |
| `endTsMs`     | number | milliseconds since Unix epoch | required    | Exclusive period end.                            |
| `updateCount` | number | tick count                    | required    | Number of priced ticks that updated this candle. |

`pool` and `venue` are required on `candle`.

### `error`

An `error` event reports a pool-level failure. The `message` contains no secrets, URLs with credentials, or API keys. When a pool emits `error` for unresolved decimals, that pool emits no ticks. Other pools continue.

| Field     | Type   | Unit | Nullability | Notes                                       |
| --------- | ------ | ---- | ----------- | ------------------------------------------- |
| `reason`  | string | code | required    | One of the reason codes below.              |
| `message` | string | text | required    | Human-readable detail with secrets removed. |

Reason codes:

| Code                  | Meaning                                                   |
| --------------------- | --------------------------------------------------------- |
| `decimalsUnavailable` | Base or quote mint decimals could not be read from chain. |
| `decodeFailed`        | The pool or a related account could not be decoded.       |
| `unsupportedVenue`    | The pool owner is not a supported venue.                  |
| `accountClosed`       | The pool account or a required related account is closed. |

### `providerSwitch`

The provider switch event reports RPC failover. `ProviderSwitchEvent` extends the shared event envelope (`EventCommon`): `version`, `type`, `pool`, `venue`, `slot`, and `tsMs`.

| Field    | Type                        | Unit | Notes                              |
| -------- | --------------------------- | ---- | ---------------------------------- |
| `from`   | `'primary'` or `'fallback'` | id   | Provider in use before the switch. |
| `to`     | `'primary'` or `'fallback'` | id   | Provider in use after the switch.  |
| `reason` | string                      | text | Failure that triggered the switch. |

`pool`, `venue`, and `slot` are `null` on this event.

## Record file format

`--record <file>` writes NDJSON. The first line is a header. Later lines are raw transport events the pipeline consumes: snapshot RPC results, account updates, slot notifications, and lifecycle markers. `watch --replay <file>` and `demo` read that file and feed the same subscription, pool-stream, and metrics path used in live mode.

A missing, truncated, or invalid record file is a decode failure and exits `4`.

Header object:

| Field            | Type   | Notes                                        |
| ---------------- | ------ | -------------------------------------------- |
| `format`         | string | Always `tadpole-record`.                     |
| `version`        | `1`    | Record format version.                       |
| `created`        | string | ISO-8601 timestamp of file creation.         |
| `tadpoleVersion` | string | Tadpole package version that wrote the file. |

Every line after the header carries `tsMs`, the observation time in milliseconds since the Unix epoch.

Account-update line:

| Field        | Type              | Notes                    |
| ------------ | ----------------- | ------------------------ |
| `type`       | `'accountUpdate'` | Discriminator.           |
| `tsMs`       | number            | Observation time.        |
| `pool`       | address           | Watched pool.            |
| `account`    | address           | Updated account.         |
| `owner`      | address           | Owner program id.        |
| `slot`       | number            | Update slot.             |
| `lamports`   | integer string    | Account lamports.        |
| `executable` | boolean           | Account executable flag. |
| `data`       | string            | Base64 account data.     |

Snapshot line:

| Field      | Type                                          | Notes                                        |
| ---------- | --------------------------------------------- | -------------------------------------------- |
| `type`     | `'snapshot'`                                  | Discriminator.                               |
| `tsMs`     | number                                        | Observation time.                            |
| `slot`     | number                                        | Snapshot slot.                               |
| `method`   | `'getAccountInfo'` or `'getMultipleAccounts'` | RPC read that produced the snapshot.         |
| `accounts` | address array                                 | Requested accounts, in request order.        |
| `values`   | array                                         | Account values or `null`, in the same order. |

Each snapshot value is `null` or an object with `owner`, `lamports`, `executable`, and base64 `data`.

Slot line:

| Field  | Type     | Notes             |
| ------ | -------- | ----------------- |
| `type` | `'slot'` | Discriminator.    |
| `tsMs` | number   | Observation time. |
| `slot` | number   | Slot number.      |

Disconnect and reconnect lines:

| Field    | Type                            | Notes                    |
| -------- | ------------------------------- | ------------------------ |
| `type`   | `'disconnect'` or `'reconnect'` | Discriminator.           |
| `tsMs`   | number                          | Observation time.        |
| `reason` | string                          | Present on `disconnect`. |

A `providerSwitch` record line carries `tsMs`, `from`, `to`, and `reason`. Lifecycle lines use the `closed` and `migrated` event objects from this contract.

Recordings omit endpoints, URLs, keys, and headers. Credential-bearing strings are redacted before they are written.

## Legacy mapping

| Legacy entry                                                                                          | Tadpole 2.0 equivalent                                                                |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `npm run app -- <TOKEN_MINT>` / `node app.js <TOKEN_MINT>`                                            | `tadpole discover <mint>` then `tadpole snapshot <pool>` or `tadpole watch <pool...>` |
| `npm run inspect -- <ACCOUNT_PUBKEY>` / `node inspectAccount.js <ACCOUNT_PUBKEY>`                     | `tadpole inspect`                                                                     |
| `npm run decode:pool -- <POOL_STATE_PUBKEY> <MARKET>` / `node tools/decodePool.js ...`                | `tadpole decode`                                                                      |
| `npm run price:pool -- <POOL_STATE_PUBKEY> <TOKEN_MINT> <MARKET>` / `node tools/priceFromPool.js ...` | `tadpole snapshot <pool>`                                                             |
| Interactive snapshot path inside `app.js`                                                             | `tadpole snapshot <pool>`                                                             |
| Interactive live path inside `app.js`                                                                 | `tadpole watch <pool...>`                                                             |
| `VAULT_ENCODING`                                                                                      | Removed. Vault decoding no longer uses this switch.                                   |
| `logs/app.log`                                                                                        | Removed. Logs go to stderr.                                                           |
| `logs/poolTicks.log`                                                                                  | Removed. Use `--record <file>` to write a recording.                                  |
| `idl/manifest.json`                                                                                   | Removed. `decode` uses the typed venue registry.                                      |

## Discover output

`discover` writes one NDJSON object when the resolved format is NDJSON:

- `version`: schema version `1`
- `mint`: requested mint
- `pools`: array of `{ pool, market, quoteMint }`

Without `SOLANATRACKER_DATA_API_KEY`, `discover` exits `2`.

## Migration notes

These notes repeat the contract so a later README rewrite can quote one source.

- The 2.0 package is `@humbledigital/tadpole`. It stays unpublished (`private`). The binary is `tadpole`.
- PR10 sets `"type": "module"`, version `2.0.0`, and `bin.tadpole`. `engines.node` stays `>=24.0.0`.
- Node.js `>=24.0.0` is required.
- Commands are `demo`, `snapshot <pool>`, `watch <pool...>` (with `--json`, `--format`, `--replay <file>`, `--record <file>`), `decode [<pool>]`, `inspect [<account>]`, and optional `discover <mint>`.
- Exit codes apply to every command. Success exits `0`. Usage error exits `2`. RPC failure exits `3`. Decode failure exits `4`.
- `discover` needs a user-supplied SolanaTracker key. Core commands never load that client.
- 2.0 removes `VAULT_ENCODING`, `idl/manifest.json`, and the `logs/app.log` and `logs/poolTicks.log` files.
- An explicit output format always wins over TTY detection. Auto detection writes text on a TTY and NDJSON otherwise. Logs always go to stderr.
- Recording happens only via `--record`.
- Each legacy script maps to the 2.0 command in the table above.
