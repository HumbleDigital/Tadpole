# Output schema

With the default `auto` output format, Tadpole writes text when stdout is a terminal and one JSON object per line (NDJSON) when stdout is not a terminal. An explicit output format takes precedence over terminal detection. `--json` selects NDJSON, and `text` writes text even to a pipe. See [configuration](configuration.md#output-format). Logs always go to stderr.

## `PoolTick`

`tadpole watch` and `tadpole snapshot` emit `PoolTick` schema version `1`. JSON writes `bigint` values as integer strings. Tadpole emits a tick only when both mint decimals are known. UI reserves are required numbers. If Tadpole cannot read the mint decimals, it emits an [`error` event](#error) for that pool and no ticks. The fields below are listed in the order defined by `PoolTickV1`.

| Field                        | Type                        | Unit                          | Nullability | Notes                                                                                          |
| ---------------------------- | --------------------------- | ----------------------------- | ----------- | ---------------------------------------------------------------------------------------------- |
| `version`                    | `1`                         | schema version                | required    | Always `1` for this contract.                                                                  |
| `tsMs`                       | number                      | milliseconds since Unix epoch | required    | Observation time.                                                                              |
| `slot`                       | number or `null`            | slot                          | nullable    | `null` when the source has no slot.                                                            |
| `venue`                      | venue id                    | identifier                    | required    | Registry venue id.                                                                             |
| `pool`                       | address                     | account                       | required    | Pool account.                                                                                  |
| `baseMint`                   | address                     | account                       | required    | Base mint after orientation.                                                                   |
| `quoteMint`                  | address                     | account                       | required    | Quote mint after orientation.                                                                  |
| `priceQuotePerBase`          | number or `null`            | quote units per base unit     | nullable    | Spot price. `null` when the pool cannot be priced.                                             |
| `baseReserve`                | bigint, JSON integer string | raw base units                | required    | Integer token amount before decimal scaling.                                                   |
| `quoteReserve`               | bigint, JSON integer string | raw quote units               | required    | Integer token amount before decimal scaling.                                                   |
| `baseDecimals`               | number                      | decimal places                | required    | Base mint decimals from the mint account.                                                      |
| `quoteDecimals`              | number                      | decimal places                | required    | Quote mint decimals from the mint account.                                                     |
| `baseReserveUi`              | number                      | base UI units                 | required    | `baseReserve / 10^baseDecimals`.                                                               |
| `quoteReserveUi`             | number                      | quote UI units                | required    | `quoteReserve / 10^quoteDecimals`.                                                             |
| `stalenessMs`                | number                      | milliseconds                  | required    | Freshness. Age of the observation at emit time.                                                |
| `health`                     | string                      | label                         | required    | `"fresh"`, `"stale"`, or `"closed"`. See health rules below.                                   |
| `reserveChange`              | object or `null`            | raw units                     | nullable    | Reserve change since the previous tick. `null` on the first tick.                              |
| `quoteReserveChangeWindowMs` | number                      | milliseconds                  | required    | Stated rolling window. Always `60000`.                                                         |
| `quoteReserveChangeNet`      | number or `null`            | quote UI units                | nullable    | Signed quote-reserve change over the window. Labeled as reserve change. `null` until filled.   |
| `quoteReserveChangeAbs`      | number or `null`            | quote UI units                | nullable    | Absolute quote-reserve change over the window. Labeled as reserve change. `null` until filled. |
| `priceImpactCp`              | number or `null`            | fraction                      | nullable    | Constant-product price-impact estimate. `null` for non-CP venues. See rules below.             |

### `reserveChange`

| Field        | Type                        | Unit            | Notes                               |
| ------------ | --------------------------- | --------------- | ----------------------------------- |
| `kind`       | `'reserveChange'`           | label           | Identifies a reserve change.        |
| `baseDelta`  | bigint, JSON integer string | raw base units  | Signed change in the base reserve.  |
| `quoteDelta` | bigint, JSON integer string | raw quote units | Signed change in the quote reserve. |

Each `reserveChange` field is required when `reserveChange` is not `null`.

Text output for a tick includes pool, venue, slot, `priceQuotePerBase`, UI reserves, `stalenessMs`, `health`, rolling quote-reserve change, `priceImpactCp` when present, and any `reserveChange`.

### Health

- `health` is `"fresh"` when `stalenessMs` is 12000 milliseconds (12 seconds) or less and the pool account is open.
- `health` is `"stale"` when `stalenessMs` is greater than 12000 milliseconds and the pool account is open.
- `health` is `"closed"` when the pool account is closed.

### Rolling quote-reserve change

`quoteReserveChangeNet` is the quote reserve in UI units at the newest sample in the 60 second window, minus the quote reserve in UI units at the oldest sample in that window. `quoteReserveChangeAbs` is the sum of the absolute changes between consecutive quote reserve samples in UI units over the same window. Both fields measure reserve change and are `null` until Tadpole has observed the pool for the full 60000 milliseconds.

### Constant-product price impact

`priceImpactCp` estimates the relative price impact of selling base tokens for quote tokens on a constant-product pool. The reference size is 1 percent of the current base reserve, rounded down to a whole raw base unit, with a minimum of 1 raw base unit when the base reserve is positive.

The estimate uses the constant-product formula with no fee: `(spotPrice - executionPrice) / spotPrice`, where both prices are quote units per base unit. The field is `null` when the venue is not constant-product, when the pool cannot be priced, or when either reserve is not positive. Constant-product venues are `raydium-amm-v4`, `raydium-amm`, `raydium-cpmm`, and `pump-amm`.

### Candles

`PoolTick` carries no candle fields. Tadpole emits candles as separate [`candle` events](#candle). Candles are built from pool state, not trades, and carry no traded volume.

#### Sample `PoolTick` (NDJSON)

Captured from `node dist/cli.js demo --json`:

```json
{
  "version": 1,
  "tsMs": 1700000000000,
  "slot": 10,
  "venue": "raydium-cpmm",
  "pool": "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
  "baseMint": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  "quoteMint": "So11111111111111111111111111111111111111112",
  "priceQuotePerBase": 2,
  "baseReserve": "2000000",
  "quoteReserve": "4000000000",
  "baseDecimals": 6,
  "quoteDecimals": 9,
  "baseReserveUi": 2,
  "quoteReserveUi": 4,
  "stalenessMs": 0,
  "health": "fresh",
  "reserveChange": null,
  "quoteReserveChangeWindowMs": 60000,
  "quoteReserveChangeNet": null,
  "quoteReserveChangeAbs": null,
  "priceImpactCp": 0.009901000000000049
}
```

## Lifecycle and health events

Tadpole emits event objects on stdout alongside `PoolTick` lines. The `type` field identifies the event. Every event carries all of the common fields below, including `providerSwitch`.

### Common event fields

| Field     | Type               | Unit                          | Nullability | Notes                                                                         |
| --------- | ------------------ | ----------------------------- | ----------- | ----------------------------------------------------------------------------- |
| `version` | `1`                | schema version                | required    | Always `1` for this contract.                                                 |
| `type`    | string             | discriminator                 | required    | `stale`, `gap`, `closed`, `migrated`, `candle`, `error`, or `providerSwitch`. |
| `pool`    | address or `null`  | account                       | nullable    | `null` on a process-wide provider switch.                                     |
| `venue`   | venue id or `null` | identifier                    | nullable    | `null` on a process-wide provider switch, and when the venue is unknown.      |
| `slot`    | number or `null`   | slot                          | nullable    | `null` when the source has no slot.                                           |
| `tsMs`    | number             | milliseconds since Unix epoch | required    | Event time.                                                                   |

For `stale`, `gap`, `migrated`, and `candle`, `pool` and `venue` are required and cannot be `null`. `pool` is also required on `closed`.

### `stale`

A stale event reports that a pool's freshness value crossed the stale threshold of 12000 milliseconds (12 seconds), including when the pool is silent and no new account update arrives. It includes the common fields and:

| Field         | Type   | Unit         | Notes                                        |
| ------------- | ------ | ------------ | -------------------------------------------- |
| `stalenessMs` | number | milliseconds | Freshness value that crossed the stale gate. |

### `gap`

A gap event reports the slots before and after an interruption. It includes the common fields and:

| Field      | Type                        | Unit | Notes                              |
| ---------- | --------------------------- | ---- | ---------------------------------- |
| `fromSlot` | bigint, JSON integer string | slot | Last slot observed before the gap. |
| `toSlot`   | bigint, JSON integer string | slot | First slot observed after the gap. |

### `closed`

A closed event reports that a pool closed. Tadpole emits no further prices for that pool. The event includes the common fields and:

| Field    | Type               | Unit       | Notes                                          |
| -------- | ------------------ | ---------- | ---------------------------------------------- |
| `venue`  | venue id or `null` | identifier | Venue id, or `null` when the venue is unknown. |
| `reason` | string             | text       | Why the pool closed.                           |

The `venue` field on a `closed` event is `VenueId | null` in `src/types.ts`.

### `migrated`

A migrated event reports that a curve completed. Tadpole stops pricing the completed curve. The event includes the common fields and:

| Field      | Type              | Unit    | Notes                                     |
| ---------- | ----------------- | ------- | ----------------------------------------- |
| `fromPool` | address           | account | Pool that completed.                      |
| `toPool`   | address or `null` | account | Destination pool, or `null` when unknown. |
| `venue`    | venue id          | id      | Destination venue.                        |

In a `migrated` event, `pool` equals `fromPool`, and `venue` is the destination venue. `toPool` is `Address | null` in `src/types.ts`.

### `candle`

Candles are price candles built from pool state, not trades, and carry no traded volume. Tadpole emits a `candle` event when a priced tick updates an interval. The open, high, low, and close values come from `priceQuotePerBase` and are expressed in quote units per base unit. The event includes the common fields and:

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

### `error`

An `error` event reports a pool-level failure. The `message` contains no secrets, URLs with credentials, or API keys. The event includes the common fields and:

| Field     | Type   | Unit | Nullability | Notes                                       |
| --------- | ------ | ---- | ----------- | ------------------------------------------- |
| `reason`  | string | code | required    | One of the reason codes below.              |
| `message` | string | text | required    | Human-readable detail with secrets removed. |

| Reason code           | Meaning                                                   |
| --------------------- | --------------------------------------------------------- |
| `decimalsUnavailable` | Base or quote mint decimals could not be read from chain. |
| `decodeFailed`        | The pool or a related account could not be decoded.       |
| `unsupportedVenue`    | The pool owner is not a supported venue.                  |
| `accountClosed`       | The pool account or a required related account is closed. |

A pool that emits `decimalsUnavailable` emits no ticks. Other pools continue.

### `providerSwitch`

A `providerSwitch` event reports RPC failover. Like every other event, it carries all of the common fields: `type`, `version`, `pool`, `venue`, `slot`, and `tsMs`. It also carries:

| Field    | Type                        | Unit | Notes                              |
| -------- | --------------------------- | ---- | ---------------------------------- |
| `from`   | `'primary'` or `'fallback'` | id   | Provider in use before the switch. |
| `to`     | `'primary'` or `'fallback'` | id   | Provider in use after the switch.  |
| `reason` | string                      | text | Failure that triggered the switch. |

The `pool`, `venue`, and `slot` fields are `null` on this event.

Common fields follow the nullability listed above, with the exceptions noted for each event. Apart from `toPool` on `migrated`, event-specific fields are required and non-null.

### Sample event NDJSON lines

Captured from `node dist/cli.js demo --json` (`candle`, `gap`, `migrated`, `stale`) and `node dist/cli.js watch So11111111111111111111111111111111111111112 --json` (`error`):

```json
{"type":"candle","version":1,"pool":"58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2","venue":"raydium-cpmm","slot":10,"tsMs":1700000000000,"interval":"1m","open":2,"high":2,"low":2,"close":2,"startTsMs":1699999980000,"endTsMs":1700000040000,"updateCount":1}
{"type":"gap","version":1,"pool":"58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2","venue":"raydium-cpmm","slot":11,"tsMs":1700000001000,"fromSlot":"10","toSlot":"11"}
{"type":"migrated","version":1,"pool":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","venue":"pump-amm","slot":21,"tsMs":1700000002510,"fromPool":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","toPool":null}
{"type":"stale","version":1,"pool":"58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2","venue":"raydium-cpmm","slot":20,"tsMs":1700000014202,"stalenessMs":12001}
{"type":"error","version":1,"pool":"So11111111111111111111111111111111111111112","venue":null,"slot":488294572,"tsMs":1798741918587,"reason":"unsupportedVenue","message":"No venue adapter for owner TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}
```

`node dist/cli.js demo --json` does not emit `closed` or `providerSwitch`. The two lines below are the exact stdout NDJSON objects asserted by `src/poolStream.test.ts`.

```json
{"type":"providerSwitch","version":1,"pool":null,"venue":null,"slot":null,"tsMs":1000,"from":"primary","to":"fallback","reason":"primary down"}
{"type":"closed","version":1,"pool":"4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi","venue":null,"slot":null,"tsMs":1000,"reason":"pool account is missing"}
```

## Decode and inspect

`tadpole decode` writes the following object when the resolved output format is NDJSON.

| Field                           | Description                                                    |
| ------------------------------- | -------------------------------------------------------------- |
| `version`                       | schema version `1`                                             |
| `venue`                         | venue id                                                       |
| `pool`                          | pool address                                                   |
| `owner`                         | owner program id                                               |
| `slot`                          | slot number, or `null` for offline decode                      |
| `baseMint`, `quoteMint`         | mint addresses                                                 |
| `baseReserve`, `quoteReserve`   | raw reserves as integer strings                                |
| `baseDecimals`, `quoteDecimals` | mint decimals                                                  |
| `priceQuotePerBase`             | quote units per base unit, or `null` when the pool is complete |
| `complete`                      | boolean                                                        |

`tadpole inspect` writes the following object when the resolved output format is NDJSON.

| Field        | Description                                                                    |
| ------------ | ------------------------------------------------------------------------------ |
| `version`    | schema version `1`                                                             |
| `account`    | account address, or `null` when only `--data` is supplied                      |
| `owner`      | owner program id                                                               |
| `slot`       | slot number, or `null` for offline inspect                                     |
| `lamports`   | lamports as an integer string                                                  |
| `executable` | boolean                                                                        |
| `dataLength` | byte length of the account data                                                |
| `decode`     | the `decode` JSON object when the owner is a supported venue, otherwise `null` |

Decimals come from the mint accounts on chain. Tadpole reads SPL Token and Token-2022 mint accounts. If Tadpole cannot resolve the decimals, `tadpole decode` and `tadpole inspect` fail with a decode failure.

## Recording and replay format

`tadpole watch <pool...> --record <file>` writes an NDJSON file. The first line is a header. Later lines are raw account-update and lifecycle events in the same form the pipeline consumes. `tadpole watch --replay <file>` and `tadpole demo` use this format. Recordings omit endpoints, URLs, and keys.

### Header

| Field            | Type   | Notes                                        |
| ---------------- | ------ | -------------------------------------------- |
| `format`         | string | Always `tadpole-record`.                     |
| `version`        | `1`    | Record format version.                       |
| `created`        | string | ISO-8601 timestamp of file creation.         |
| `tadpoleVersion` | string | Tadpole package version that wrote the file. |

### Account-update line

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

### Lifecycle lines

Lifecycle lines use the `closed` and `migrated` event objects described above.
