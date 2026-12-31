<!--
SPDX-License-Identifier: Apache-2.0
Copyright Humble Digital LLC
-->

# Tadpole 2.0 CLI contract

This document is the frozen CLI contract for Tadpole 2.0. Implementation of the commands lands in later pull requests. Legacy JavaScript scripts stay in place until a later removal change.

## Package

- Package name: `@humbledigital/tadpole`
- Publish status: unpublished (`"private": true`)
- Binary name: `tadpole`
- `engines.node`: `>=24.0.0`

PR10 changes `package.json` to `"type": "module"`, version `2.0.0`, with `bin: { "tadpole": ... }`. The package stays private and unpublished. `engines.node` stays `>=24.0.0`.

## Commands

| Command                   | Purpose                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `tadpole demo`            | Run the built-in demonstration flow. Replays the built-in `--record` fixture.                                |
| `tadpole snapshot <pool>` | Print one snapshot for a pool.                                                                               |
| `tadpole watch <pool...>` | Stream pool ticks. Flags: `--json`, `--replay <file>`, `--record <file>`.                                    |
| `tadpole decode`          | Decode a pool account through the typed venue registry.                                                      |
| `tadpole inspect`         | Inspect a raw account.                                                                                       |
| `tadpole discover <mint>` | Optional. Requires a user-supplied SolanaTracker API key. Core commands never load the SolanaTracker client. |

## Output

When stdout is a TTY, Tadpole prints human-readable output. Tadpole writes NDJSON on stdout when `--json` is set, and when stdout is not a TTY. Logs always go to stderr.

- Recording happens when `--record` is set.
- Tadpole 2.0 removes `VAULT_ENCODING`.
- Tadpole 2.0 removes the `logs/app.log` and `logs/poolTicks.log` files.
- Credentials in URLs are redacted in logs, errors, ticks, events, and recordings.

## Decode and inspect

`decode` maps the account owner program id to an adapter in the typed venue registry in `src/venues`. Tadpole 2.0 removes `idl/manifest.json`.

### Supported venues

| Venue                         | Venue id            | Program id                                     | Registry on `main` at `c53c03ca` |
| ----------------------------- | ------------------- | ---------------------------------------------- | -------------------------------- |
| Raydium AMM v4                | `raydium-amm-v4`    | `675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8` | Yes                              |
| Raydium CPMM                  | `raydium-cpmm`      | `CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C` | Yes                              |
| Raydium CLMM                  | `raydium-clmm`      | `CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK` | Lands with 2.0                   |
| Raydium LaunchLab             | `raydium-launchlab` | `LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj`  | Lands with 2.0                   |
| Meteora DLMM                  | `meteora-dlmm`      | `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo`  | Lands with 2.0                   |
| Meteora DAMM v2               | `meteora-dyn-v2`    | `cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG`  | Lands with 2.0                   |
| Meteora dynamic bonding curve | `meteora-curve`     | `dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN`  | Lands with 2.0                   |
| Pump.fun bonding curve        | `pumpfun`           | `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P`  | Yes                              |
| Pump AMM                      | `pump-amm`          | `pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA`  | Yes                              |

`raydium-amm` is an alias of `raydium-amm-v4`.

### Arguments

`tadpole decode` accepts these inputs.

- Positional pool address. Tadpole fetches the account over RPC, then decodes it.
- `--data <base64>` with `--owner <program-id>` for offline decode. `--pool <address>` labels the result when the caller has a pool address.
- A pool address together with `--data` and `--owner`. Tadpole uses the supplied bytes and skips the RPC fetch.

`tadpole inspect` accepts these inputs.

- Positional account address. Tadpole fetches the account over RPC.
- `--data <base64>` with `--owner <program-id>` for offline inspect. `--account <address>` labels the result when the caller has an address.

Shared flags for both commands:

- `--json` forces NDJSON on stdout.
- `--base-mint <mint>` and `--quote-mint <mint>` set orientation.
- `--config <path>` selects the JSON config file.

Pump.fun bonding curve accounts do not store the base mint. `decode` and `inspect` of those accounts require `--base-mint` or `--quote-mint`. Other venues that omit a mint from the pool account use the same flags.

### Output shape

TTY output for `decode` prints labeled lines for venue, pool, owner, slot, base mint, quote mint, raw reserves, decimals, and `priceQuotePerBase`. TTY output for `inspect` prints labeled lines for address, owner, slot, lamports, executable, data length, and the decode result when the owner is a supported venue.

`--json` mode, and non-TTY stdout, write one NDJSON object.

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

### Exit codes

| Code | Meaning        |
| ---- | -------------- |
| `0`  | Success        |
| `2`  | Usage error    |
| `3`  | RPC failure    |
| `4`  | Decode failure |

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
| Reconnect max attempts  | `TADPOLE_RECONNECT_MAX_ATTEMPTS`     | `--reconnect-max-attempts`                | `reconnect.maxAttempts`    | `5`                                        |
| Reconnect initial delay | `TADPOLE_RECONNECT_INITIAL_DELAY_MS` | `--reconnect-initial-delay-ms`            | `reconnect.initialDelayMs` | `250`                                      |
| Reconnect max delay     | `TADPOLE_RECONNECT_MAX_DELAY_MS`     | `--reconnect-max-delay-ms`                | `reconnect.maxDelayMs`     | `8000`                                     |
| Reconnect jitter ratio  | `TADPOLE_RECONNECT_JITTER_RATIO`     | `--reconnect-jitter-ratio`                | `reconnect.jitterRatio`    | `0.2`                                      |
| Failover threshold      | `TADPOLE_RECONNECT_FAILOVER_AFTER`   | `--reconnect-failover-after`              | `reconnect.failoverAfter`  | `3`                                        |
| Log level               | `TADPOLE_LOG_LEVEL`                  | `--log-level`                             | `logLevel`                 | `info`                                     |
| Output format           | `TADPOLE_OUTPUT_FORMAT`              | `--output-format`                         | `outputFormat`             | TTY selects text. Non-TTY selects NDJSON.  |

`--json` forces NDJSON and overrides `outputFormat`.

`src/config.ts` reads every environment variable in this table except `SOLANATRACKER_DATA_API_KEY`. `discover` reads `SOLANATRACKER_DATA_API_KEY`. Core commands never load that client.

### Validation

- Pool addresses, base mint, and quote mint must be valid Solana addresses.
- RPC URLs must use `http` or `https`. Validation errors print the redacted URL.
- Commitment must be `processed`, `confirmed`, or `finalized`.
- Candle intervals match `^[1-9][0-9]*(s|m|h|d)$`. At least one interval is required.
- Subscription limit is a positive integer `<= 1024`.
- Reconnect max attempts is a positive integer `<= 32`.
- Reconnect initial delay and max delay are positive integers. Max delay must be `>=` initial delay.
- Reconnect jitter ratio is a number `>= 0` and `<= 1`.
- Failover threshold is a positive integer `<= 32`.
- Log level must be `error`, `warn`, `info`, or `debug`.
- Output format must be `ndjson` or `text`.
- The JSON config file must be a JSON object. RPC URL keys `rpcUrl`, `rpc`, and `fallbackRpcUrl` are rejected.

## PoolTick

`watch` and `snapshot` emit `PoolTick` schema version `1`. JSON writes `bigint` values as integer strings.

| Field               | Type                        | Unit                          | Nullability | Notes                                                             |
| ------------------- | --------------------------- | ----------------------------- | ----------- | ----------------------------------------------------------------- |
| `version`           | `1`                         | schema version                | required    | Always `1` for this contract.                                     |
| `tsMs`              | number                      | milliseconds since Unix epoch | required    | Observation time.                                                 |
| `slot`              | number or `null`            | slot                          | nullable    | `null` when the source has no slot.                               |
| `venue`             | venue id                    | identifier                    | required    | Registry venue id.                                                |
| `pool`              | address                     | account                       | required    | Pool account.                                                     |
| `baseMint`          | address                     | account                       | required    | Base mint after orientation.                                      |
| `quoteMint`         | address                     | account                       | required    | Quote mint after orientation.                                     |
| `priceQuotePerBase` | number or `null`            | quote units per base unit     | nullable    | Spot price. `null` when the pool cannot be priced.                |
| `baseReserve`       | bigint, JSON integer string | raw base units                | required    | Integer token amount before decimal scaling.                      |
| `quoteReserve`      | bigint, JSON integer string | raw quote units               | required    | Integer token amount before decimal scaling.                      |
| `baseDecimals`      | number                      | decimal places                | required    | Base mint decimals.                                               |
| `quoteDecimals`     | number                      | decimal places                | required    | Quote mint decimals.                                              |
| `baseReserveUi`     | number or `null`            | base UI units                 | nullable    | `baseReserve / 10^baseDecimals` when known.                       |
| `quoteReserveUi`    | number or `null`            | quote UI units                | nullable    | `quoteReserve / 10^quoteDecimals` when known.                     |
| `stalenessMs`       | number                      | milliseconds                  | required    | Freshness. Age of the observation at emit time.                   |
| `reserveChange`     | object or `null`            | raw units                     | nullable    | Reserve change since the previous tick. `null` on the first tick. |

`reserveChange` fields:

| Field        | Type                        | Unit            | Notes                               |
| ------------ | --------------------------- | --------------- | ----------------------------------- |
| `kind`       | `'reserveChange'`           | label           | Identifies a reserve change.        |
| `baseDelta`  | bigint, JSON integer string | raw base units  | Signed change in the base reserve.  |
| `quoteDelta` | bigint, JSON integer string | raw quote units | Signed change in the quote reserve. |

TTY tick lines include pool, venue, slot, `priceQuotePerBase`, UI reserves, `stalenessMs`, and any `reserveChange`.

## Events

Stdout event objects use `type` as the discriminator. Every event carries schema version, pool, venue, slot, and timestamp.

Common fields:

| Field     | Type               | Unit                          | Nullability | Notes                                                      |
| --------- | ------------------ | ----------------------------- | ----------- | ---------------------------------------------------------- |
| `version` | `1`                | schema version                | required    | Always `1` for this contract.                              |
| `type`    | string             | discriminator                 | required    | `stale`, `gap`, `closed`, `migrated`, or `providerSwitch`. |
| `pool`    | address or `null`  | account                       | nullable    | `null` on a process-wide provider switch.                  |
| `venue`   | venue id or `null` | identifier                    | nullable    | `null` on a process-wide provider switch.                  |
| `slot`    | number or `null`   | slot                          | nullable    | `null` when the source has no slot.                        |
| `tsMs`    | number             | milliseconds since Unix epoch | required    | Event time.                                                |

### `stale`

| Field         | Type   | Unit         | Notes                                        |
| ------------- | ------ | ------------ | -------------------------------------------- |
| `stalenessMs` | number | milliseconds | Freshness value that crossed the stale gate. |

### `gap`

| Field      | Type                        | Unit | Notes                              |
| ---------- | --------------------------- | ---- | ---------------------------------- |
| `fromSlot` | bigint, JSON integer string | slot | Last slot observed before the gap. |
| `toSlot`   | bigint, JSON integer string | slot | First slot observed after the gap. |

### `closed`

| Field    | Type   | Unit | Notes                |
| -------- | ------ | ---- | -------------------- |
| `reason` | string | text | Why the pool closed. |

### `migrated`

| Field      | Type     | Unit    | Notes                |
| ---------- | -------- | ------- | -------------------- |
| `fromPool` | address  | account | Pool that completed. |
| `toPool`   | address  | account | Destination pool.    |
| `venue`    | venue id | id      | Destination venue.   |

`pool` on `migrated` equals `fromPool`.

### `providerSwitch`

The provider switch event reports RPC failover.

| Field    | Type                        | Unit | Notes                              |
| -------- | --------------------------- | ---- | ---------------------------------- |
| `from`   | `'primary'` or `'fallback'` | id   | Provider in use before the switch. |
| `to`     | `'primary'` or `'fallback'` | id   | Provider in use after the switch.  |
| `reason` | string                      | text | Failure that triggered the switch. |

`pool`, `venue`, and `slot` are `null` on this event.

## Record file format

`--record <file>` writes NDJSON. The first line is a header. Later lines are raw account-update and lifecycle events in the same form the pipeline consumes. `watch --replay <file>` and `demo` read that file.

Header object:

| Field            | Type   | Notes                                        |
| ---------------- | ------ | -------------------------------------------- |
| `format`         | string | Always `tadpole-record`.                     |
| `version`        | `1`    | Record format version.                       |
| `created`        | string | ISO-8601 timestamp of file creation.         |
| `tadpoleVersion` | string | Tadpole package version that wrote the file. |

Account-update line:

| Field        | Type              | Notes                    |
| ------------ | ----------------- | ------------------------ |
| `type`       | `'accountUpdate'` | Discriminator.           |
| `pool`       | address           | Watched pool.            |
| `account`    | address           | Updated account.         |
| `owner`      | address           | Owner program id.        |
| `slot`       | number            | Update slot.             |
| `lamports`   | integer string    | Account lamports.        |
| `executable` | boolean           | Account executable flag. |
| `data`       | string            | Base64 account data.     |

Lifecycle lines use the `closed` and `migrated` event objects from this contract.

Recordings omit endpoints, URLs, and keys.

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

## Migration notes

These notes repeat the contract so a later README rewrite can quote one source.

- The 2.0 package is `@humbledigital/tadpole`. It stays unpublished (`private`). The binary is `tadpole`.
- PR10 sets `"type": "module"`, version `2.0.0`, and `bin.tadpole`. `engines.node` stays `>=24.0.0`.
- Node.js `>=24.0.0` is required.
- Commands are `demo`, `snapshot <pool>`, `watch <pool...>` (with `--json`, `--replay <file>`, `--record <file>`), `decode`, `inspect`, and optional `discover <mint>`.
- `discover` needs a user-supplied SolanaTracker key. Core commands never load that client.
- 2.0 removes `VAULT_ENCODING`, `idl/manifest.json`, and the `logs/app.log` and `logs/poolTicks.log` files.
- When stdout is a TTY, Tadpole prints human-readable output. NDJSON goes to stdout when `--json` is set, and when stdout is not a TTY. Logs always go to stderr.
- Recording happens only via `--record`.
- Each legacy script maps to the 2.0 command in the table above.
