# CLI reference

The `tadpole` command runs read-only pool snapshots, multi-pool WebSocket streams, account decoding, offline demos, and optional token pool discovery. No wallet is needed.

## Output streams and exit behavior

- With the default `auto` output format, Tadpole prints human-readable text when stdout is a terminal and newline-delimited JSON (NDJSON) when stdout is not a terminal.
- An explicit format takes precedence over terminal detection. Set it with `--json`, `--format`, `--output-format`, `TADPOLE_OUTPUT_FORMAT`, or the `outputFormat` config key.
- `--json` sets the format to NDJSON. With `text`, Tadpole writes text even when stdout is a pipe. See [output format](configuration.md#output-format) for precedence.
- Logs always go to stderr.
- Recording is opt-in. Pass `--record <file>` to `tadpole watch` to turn it on.
- Pressing `Ctrl+C` (`SIGINT`) or sending `SIGTERM` closes all WebSocket subscriptions and clears all timers before exiting.

`tadpole watch` accepts `--json`, `--format`, `--replay <file>`, and `--record <file>`. `--format` accepts `auto`, `ndjson`, or `text`.

## Exit codes

These codes apply to every command.

| Code | Meaning        |
| ---- | -------------- |
| `0`  | Success        |
| `2`  | Usage error    |
| `3`  | RPC failure    |
| `4`  | Decode failure |

## Commands

### `tadpole demo`

Replays the built-in recording fixture through the full Tadpole pipeline offline. Requires no environment variables, no config file, and no network access.

```bash
tadpole demo
```

The demo runs in a few seconds and shows multiple pools, ticks, candles, and a simulated disconnect and recovery.

Terminal output (excerpt from `node dist/cli.js demo`):

```text
info Running Tadpole demo
pool=58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 venue=raydium-cpmm slot=10 priceQuotePerBase=2 baseReserveUi=2 quoteReserveUi=4 stalenessMs=0 health=fresh quoteReserveChangeNet=null quoteReserveChangeAbs=null priceImpactCp=0.009901000000000049
type=candle pool=58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 venue=raydium-cpmm slot=10 tsMs=1700000000000 interval=1m open=2 high=2 low=2 close=2 startTsMs=1699999980000 endTsMs=1700000040000 updateCount=1
type=gap pool=58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 venue=raydium-cpmm slot=11 tsMs=1700000001000 fromSlot=10 toSlot=11
...
type=stale pool=58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 venue=raydium-cpmm slot=22 tsMs=1700000026512 stalenessMs=12001
```

NDJSON output (excerpt from `node dist/cli.js demo --json`):

```json
{"version":1,"tsMs":1700000000000,"slot":10,"venue":"raydium-cpmm","pool":"58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2","baseMint":"DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263","quoteMint":"So11111111111111111111111111111111111111112","priceQuotePerBase":2,"baseReserve":"2000000","quoteReserve":"4000000000","baseDecimals":6,"quoteDecimals":9,"baseReserveUi":2,"quoteReserveUi":4,"stalenessMs":0,"health":"fresh","reserveChange":null,"quoteReserveChangeWindowMs":60000,"quoteReserveChangeNet":null,"quoteReserveChangeAbs":null,"priceImpactCp":0.009901000000000049}
{"type":"candle","version":1,"pool":"58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2","venue":"raydium-cpmm","slot":10,"tsMs":1700000000000,"interval":"1m","open":2,"high":2,"low":2,"close":2,"startTsMs":1699999980000,"endTsMs":1700000040000,"updateCount":1}
...
```

### `tadpole snapshot <pool>`

Fetches the current on-chain state for one pool account, detects the venue from its owner program, decodes the pool and required vault accounts, and prints one `PoolTick`.

```bash
tadpole snapshot <pool>
```

Terminal output from `node dist/cli.js snapshot 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2`:

```text
pool=58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 venue=raydium-amm-v4 slot=488294393 priceQuotePerBase=59.286191573574726 baseReserveUi=78092.509216541 quoteReserveUi=4629807.461873 stalenessMs=0 health=fresh quoteReserveChangeNet=null quoteReserveChangeAbs=null priceImpactCp=0.009900990105547283
type=candle pool=58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 venue=raydium-amm-v4 slot=488294393 tsMs=1798741879886 interval=1m open=59.286191573574726 high=59.286191573574726 low=59.286191573574726 close=59.286191573574726 startTsMs=1798741860000 endTsMs=1798741920000 updateCount=1
```

NDJSON output from `node dist/cli.js snapshot 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 --json`:

```json
{"version":1,"tsMs":1798741880221,"slot":488294395,"venue":"raydium-amm-v4","pool":"58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2","baseMint":"So11111111111111111111111111111111111111112","quoteMint":"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v","priceQuotePerBase":59.28621715221509,"baseReserve":"78092492391379","quoteReserve":"4629808461873","baseDecimals":9,"quoteDecimals":6,"baseReserveUi":78092.492391379,"quoteReserveUi":4629808.461873,"stalenessMs":0,"health":"fresh","reserveChange":null,"quoteReserveChangeWindowMs":60000,"quoteReserveChangeNet":null,"quoteReserveChangeAbs":null,"priceImpactCp":0.009900990104851569}
{"type":"candle","version":1,"pool":"58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2","venue":"raydium-amm-v4","slot":488294395,"tsMs":1798741880221,"interval":"1m","open":59.28621715221509,"high":59.28621715221509,"low":59.28621715221509,"close":59.28621715221509,"startTsMs":1798741860000,"endTsMs":1798741920000,"updateCount":1}
```

### `tadpole watch <pool...>`

Subscribes to one or more pools over a shared WebSocket connection per provider and streams live ticks, candles, and health events.

```bash
tadpole watch <pool1> <pool2>
tadpole watch <pool1> <pool2> --json
```

#### Recording and replay

Recording happens only when you pass `--record <file>`. Use it during a live watch session to record raw stream events, then replay them offline through the same pipeline with `--replay <file>`. Recorded files exclude RPC endpoints and API keys.

```bash
tadpole watch <pool1> --record <file>
tadpole watch --replay <file>
```

A recording is an NDJSON file with a header followed by raw account-update and lifecycle events. See [recording and replay format](output-schema.md#recording-and-replay-format).

Recording header and live watch NDJSON excerpt (`node dist/cli.js watch 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 --json --record session.ndjson`):

```json
{"format":"tadpole-record","version":1,"created":"2026-12-31T18:31:35.958Z","tadpoleVersion":"2.0.0"}
{"type":"snapshot","tsMs":1798741896289,"slot":488294471,"method":"getAccountInfo","accounts":["58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2"],"values":[...]}
...
```

Replay output (`node dist/cli.js watch --replay session.ndjson --json`):

```json
{"version":1,"tsMs":1798741896289,"slot":488294472,"venue":"raydium-amm-v4","pool":"58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2","baseMint":"So11111111111111111111111111111111111111112","quoteMint":"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v","priceQuotePerBase":59.291638847584785,"baseReserve":"78088927243029","quoteReserve":"4630020472089","baseDecimals":9,"quoteDecimals":6,"baseReserveUi":78088.927243029,"quoteReserveUi":4630020.472089,"stalenessMs":0,"health":"fresh","reserveChange":null,"quoteReserveChangeWindowMs":60000,"quoteReserveChangeNet":null,"quoteReserveChangeAbs":null,"priceImpactCp":0.00990099010655446}
{"type":"candle","version":1,"pool":"58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2","venue":"raydium-amm-v4","slot":488294472,"tsMs":1798741896289,"interval":"1m","open":59.291638847584785,"high":59.291638847584785,"low":59.291638847584785,"close":59.291638847584785,"startTsMs":1798741860000,"endTsMs":1798741920000,"updateCount":1}
...
```

### `tadpole decode [<pool>]`

Decodes a pool account through the typed venue registry in `src/venues`, using the account owner program ID to select the adapter.

```bash
tadpole decode <pool>
tadpole decode <pool> --json
tadpole decode --data <base64> --owner <program-id>
tadpole decode <pool> --data <base64> --owner <program-id>
```

- With a positional pool address, Tadpole fetches the account over RPC and decodes it.
- With `--data <base64>` and `--owner <program-id>`, Tadpole decodes offline. Add `--pool <address>` to label the result with a pool address.
- With a positional pool address together with `--data` and `--owner`, Tadpole uses the supplied bytes and skips the RPC fetch.

Terminal output prints labeled lines for venue, pool, owner, slot, base mint, quote mint, raw reserves, decimals, and `priceQuotePerBase`. When the resolved output format is NDJSON, Tadpole writes one NDJSON object with the fields in [output schema](output-schema.md#decode-and-inspect).

Terminal output from `node dist/cli.js decode 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2`:

```text
venue: raydium-amm-v4
pool: 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2
owner: 675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8
slot: 488294397
baseMint: So11111111111111111111111111111111111111112
quoteMint: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
baseReserve: 78092492391379
quoteReserve: 4629808461873
baseDecimals: 9
quoteDecimals: 6
priceQuotePerBase: 59.28621715221509
```

NDJSON output from `node dist/cli.js decode 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 --json`:

```json
{
  "version": 1,
  "venue": "raydium-amm-v4",
  "pool": "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
  "owner": "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  "slot": 488294398,
  "baseMint": "So11111111111111111111111111111111111111112",
  "quoteMint": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "baseReserve": "78092475566225",
  "quoteReserve": "4629809461873",
  "baseDecimals": 9,
  "quoteDecimals": 6,
  "priceQuotePerBase": 59.286242730860394,
  "complete": false
}
```

### `tadpole inspect [<account>]`

Inspects a raw account.

```bash
tadpole inspect <account>
tadpole inspect <account> --json
tadpole inspect --data <base64> --owner <program-id>
```

- With a positional account address, Tadpole fetches the account over RPC.
- With `--data <base64>` and `--owner <program-id>`, Tadpole inspects the account offline. Add `--account <address>` to label the result with an address.

Terminal output prints labeled lines for address, owner, slot, lamports, executable, and data length. If the owner is a supported venue, it also prints the decode result. When the resolved output format is NDJSON, Tadpole writes one NDJSON object with the fields in [output schema](output-schema.md#decode-and-inspect).

Terminal output from `node dist/cli.js inspect 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2`:

```text
account: 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2
owner: 675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8
slot: 488294400
lamports: 5531778695
executable: false
dataLength: 752
venue: raydium-amm-v4
pool: 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2
baseMint: So11111111111111111111111111111111111111112
quoteMint: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
priceQuotePerBase: 59.286242730860394
```

NDJSON output from `node dist/cli.js inspect 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2 --json`:

```json
{
  "version": 1,
  "account": "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
  "owner": "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  "slot": 488294402,
  "lamports": "5531778695",
  "executable": false,
  "dataLength": 752,
  "decode": {
    "version": 1,
    "venue": "raydium-amm-v4",
    "pool": "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
    "owner": "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
    "slot": 488294402,
    "baseMint": "So11111111111111111111111111111111111111112",
    "quoteMint": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "baseReserve": "78092475566225",
    "quoteReserve": "4629809461873",
    "baseDecimals": 9,
    "quoteDecimals": 6,
    "priceQuotePerBase": 59.286242730860394,
    "complete": false
  }
}
```

#### Shared flags for decode and inspect

| Flag                                                                    | Purpose                                   |
| ----------------------------------------------------------------------- | ----------------------------------------- |
| `--json`                                                                | Forces NDJSON on stdout.                  |
| `--format <auto\|ndjson\|text>`, `--output-format <auto\|ndjson\|text>` | Sets the output format.                   |
| `--base-mint <mint>`                                                    | Sets the base mint used for orientation.  |
| `--quote-mint <mint>`                                                   | Sets the quote mint used for orientation. |
| `--config <path>`                                                       | Selects the JSON config file.             |

Pump.fun bonding curve accounts do not store the base mint. To run `decode` or `inspect` on one of those accounts, pass `--base-mint` or `--quote-mint`. Use the same flags for other venues whose pool account omits a mint.

<a id="discover"></a>

### `tadpole discover <mint>` (optional)

Lists liquidity pools for a token mint using SolanaTracker when you provide your own API key in `SOLANATRACKER_DATA_API_KEY`.

Need a key? [Sign up for SolanaTracker](https://www.solanatracker.io/r/mrmhjjzx). This is David Carolan's referral link.

```bash
tadpole discover <mint>
```

Core commands (`demo`, `snapshot`, `watch`, `decode`, `inspect`) never load the SolanaTracker client and never require a vendor API key.
