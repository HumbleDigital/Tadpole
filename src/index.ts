// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

export {
  DEFAULT_RPC_URL,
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
  RpcProviderId,
  StaleEvent,
  TadpoleEvent,
  VenueId,
} from './types.js';
export { VENUE_IDS } from './types.js';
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
