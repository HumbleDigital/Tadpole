# Library usage

Tadpole is written in strict TypeScript ESM targeting Node.js 24 or later and compiles its programmatic entry point to `dist/index.js` with declarations in `dist/index.d.ts`.

The `@humbledigital/tadpole` package is unpublished. Clone the repository from source and build it locally with `npm ci && npm run build` before importing it from another local TypeScript project or script.

## Package exports

`package.json` defines the root entry point and eight subpath exports:

| Export path                      | Compiled module          | Types                      |
| -------------------------------- | ------------------------ | -------------------------- |
| `@humbledigital/tadpole` (`.`)   | `./dist/index.js`        | `./dist/index.d.ts`        |
| `@humbledigital/tadpole/config`  | `./dist/config.js`       | `./dist/config.d.ts`       |
| `@humbledigital/tadpole/rpc`     | `./dist/rpc/index.js`    | `./dist/rpc/index.d.ts`    |
| `@humbledigital/tadpole/venues`  | `./dist/venues/index.js` | `./dist/venues/index.d.ts` |
| `@humbledigital/tadpole/stream`  | `./dist/poolStream.js`   | `./dist/poolStream.d.ts`   |
| `@humbledigital/tadpole/metrics` | `./dist/metrics.js`      | `./dist/metrics.d.ts`      |
| `@humbledigital/tadpole/record`  | `./dist/record.js`       | `./dist/record.d.ts`       |
| `@humbledigital/tadpole/replay`  | `./dist/replay.js`       | `./dist/replay.d.ts`       |
| `@humbledigital/tadpole/demo`    | `./dist/demo.js`         | `./dist/demo.d.ts`         |

## What the library exposes

The root entry point (`dist/index.js`) re-exports the same read-only pipeline used by the CLI:

- **Configuration loading and validation** (`src/config.ts`): `loadTadpoleConfig`, `DEFAULT_RPC_URL`, `DEFAULT_SETTLE_MS`, `MAX_SETTLE_MS`, `ConfigError`, and types `TadpoleConfig`, `ConfigInput`, `ReconnectConfig`, `RpcEndpoints`.
- **Read-only RPC client and failover layer** (`src/rpc/index.ts`): `createReadOnlyRpc`, `systemClock` (from `./rpc`), and types `ReadOnlyRpc`, `ReadOnlyRpcDeps`, `AccountInfoResult`, `MultipleAccountsResult`, `AccountNotification`, `SubscriptionConnection`, `ProviderSwitchEvent`.
- **Venue registry and account decoders** (`src/venues/index.ts`): `createVenueRegistry`, `createMintDecimalsCache`, `decodePoolAccount`, `spotPriceQuotePerBase`, `orientMints`, `estimateConstantProductPriceImpact`, `VenueError`, and types `VenueRegistry`, `VenueAdapter`, `PoolDecode`, `PoolState`, `VenueId`.
- **Synchronized multi-pool stream and pipeline** (`src/subscriptions.ts`, `src/poolStream.ts`, `src/poolPipeline.ts`): `createSubscriptionHub`, `createPoolStream`, `createPoolPipeline`, `SubscriptionLimitError`, and types `SubscriptionHub`, `PoolStream`, `PoolStreamEvent`, `PoolPipeline`, `PoolPipelineOutput`. `PoolPipeline` exposes `watch(pools)`, `onEvent(listener)`, `events()` (`AsyncIterable<PoolPipelineOutput>`), and `close()`.
- **Metrics, candles, and health events** (`src/metrics.ts`, `src/types.ts`): `createPoolMetrics`, `serializeJson`, `STALE_AFTER_MS`, `QUOTE_RESERVE_CHANGE_WINDOW_MS`, and types `PoolTick`, `PoolTickV1`, `TadpoleEvent`, `CandleEvent`, `StaleEvent`, `GapEvent`, `ClosedEvent`, `MigratedEvent`, `ErrorEvent`, `ProviderSwitchEvent`.
- **Offline demo, recording, and replay** (`src/demo.ts`, `src/record.ts`, `src/replay.ts`): `runDemo`, `replayWatch`, `replayRecordText`, `createRecorder`, `loadRecordFile`, `createReplayTransport`, `createVirtualClock`.

## Offline example

The example below compiles under strict TypeScript ESM (`--module NodeNext`) and runs offline against the built `dist/index.js` entry point:

```ts
import {
  createVenueRegistry,
  loadTadpoleConfig,
  runDemo,
  serializeJson,
  type PoolPipelineOutput,
} from '@humbledigital/tadpole';

const config = loadTadpoleConfig({ argv: [], env: {} });
const registry = createVenueRegistry();
const items: PoolPipelineOutput[] = [];

const result = await runDemo({
  output: (item) => items.push(item),
});

const ticks = items.filter((item) => !('type' in item));
const events = items.filter((item) => 'type' in item);

console.log(
  'commitment:',
  config.commitment,
  'venues:',
  registry.adapters.size,
  'ticks:',
  ticks.length,
  'events:',
  events.length,
  'result.events:',
  result.events.length,
);
console.log('first tick:', serializeJson(ticks[0]));
```

## Resource cleanup

Always call `pipeline.close()` (or `stream.close()`) when your application exits or stops watching a pool. Closing releases all shared WebSocket subscriptions and clears reconnect, ping, and staleness timers.

## No wallet or execution APIs

The library contains no wallet, signing, swap, or transaction-sending functions. Every RPC call is read-only.
