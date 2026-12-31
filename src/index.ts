// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

export {
  DEFAULT_RPC_URL,
  DEFAULT_SETTLE_MS,
  MAX_SETTLE_MS,
  loadTadpoleConfig,
  ConfigError,
  type ConfigInput,
  type ReconnectConfig,
  type RpcEndpoints,
  type TadpoleConfig,
} from './config.js';
export { redactText, redactUnknown, redactUrl } from './redact.js';
export {
  createReadOnlyRpc,
  type AccountInfoResult,
  type AccountNotification,
  type MultipleAccountsResult,
  type ReadOnlyRpc,
  type ReadOnlyRpcDeps,
  type SubscriptionConnection,
} from './rpc/index.js';
export {
  createSubscriptionHub,
  SubscriptionLimitError,
  type SubscriptionHub,
  type SubscriptionHubOptions,
} from './subscriptions.js';
export {
  createPoolStream,
  type PoolStream,
  type PoolStreamEvent,
  type PoolStreamOptions,
} from './poolStream.js';
export {
  candleIntervalMs,
  createPoolMetrics,
  healthFromStaleness,
  isConstantProductVenue,
  priceImpactCp,
  QUOTE_RESERVE_CHANGE_WINDOW_MS,
  rollingQuoteReserveChange,
  serializeJson,
  STALE_AFTER_MS,
  uiReserve,
  type FreshnessMetricsResult,
  type MetricsClock,
  type PoolMetrics,
  type SnapshotMetricsResult,
} from './metrics.js';
export {
  createPoolPipeline,
  type PoolPipeline,
  type PoolPipelineOptions,
  type PoolPipelineOutput,
} from './poolPipeline.js';
export { installShutdownSignals, type SignalSource } from './shutdown.js';
export {
  createRecorder,
  parseRecordText,
  recordRpc,
  RecordError,
  RECORD_EXIT_CODE,
  RECORD_FORMAT,
  RECORD_VERSION,
  type Recorder,
  type RecorderOptions,
} from './record.js';
export { createReplayTransport, loadRecordFile, type ReplayTransport } from './replay.js';
export { createVirtualClock, type VirtualClock } from './virtualClock.js';
export {
  replayRecordText,
  replayWatch,
  runDemo,
  type DemoResult,
  type ReplayWatchOptions,
  type RunDemoOptions,
} from './demo.js';
export {
  DEMO_BASE_MINT,
  DEMO_CLMM_POOL,
  DEMO_CPMM_POOL,
  DEMO_CREATED,
  DEMO_POOLS,
  DEMO_PUMP_POOL,
  DEMO_START_MS,
  demoExpectedPath,
  demoFixturePath,
} from './demoFixture.js';
export type {
  CandleEvent,
  ClosedEvent,
  Commitment,
  ErrorEvent,
  ErrorReason,
  GapEvent,
  LogLevel,
  MigratedEvent,
  OutputFormat,
  PoolSnapshotEvent,
  PoolState,
  PoolTick,
  PoolTickV1,
  ProviderSwitchEvent,
  RecordAccountUpdate,
  RecordAccountValue,
  RecordDisconnect,
  RecordEvent,
  RecordFile,
  RecordHeader,
  RecordLifecycleEvent,
  RecordProviderSwitch,
  RecordReconnect,
  RecordSlot,
  RecordSnapshot,
  RpcProviderId,
  StaleEvent,
  TadpoleEvent,
  VenueId,
} from './types.js';
export { VENUE_IDS } from './types.js';
export { TADPOLE_VERSION } from './version.js';
export {
  resolveOutputFormat,
  formatPipelineOutput,
  formatTickText,
  formatEventText,
  type ResolvedOutputFormat,
} from './cliFormat.js';
export { parseCli, cliUsage, type CliCommand, type CliParseResult } from './cliParse.js';
export { runCli, type CliDeps } from './cli.js';
export { decodePoolAccount, type DecodeJson, type InspectJson } from './decodePool.js';
export {
  discoverPools,
  requireDiscoverKey,
  DiscoverError,
  type DiscoverClient,
  type DiscoverResult,
} from './discover.js';
export {
  createMintDecimalsCache,
  createVenueRegistry,
  estimateConstantProductPriceImpact,
  orientMints,
  reserveChange,
  spotPriceQuotePerBase,
  VenueError,
  type PoolDecode,
  type VenueAdapter,
  type VenueRegistry,
} from './venues/index.js';
