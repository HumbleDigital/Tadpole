// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';

export const VENUE_IDS = [
  'raydium-cpmm',
  'raydium-amm',
  'raydium-amm-v4',
  'raydium-clmm',
  'meteora-dlmm',
  'meteora-dyn-v2',
  'meteora-curve',
  'pump-amm',
  'pumpfun',
  'raydium-launchlab',
] as const;

export type VenueId = (typeof VENUE_IDS)[number];

export type Commitment = 'processed' | 'confirmed' | 'finalized';

export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

export type OutputFormat = 'ndjson' | 'text';

export type RpcProviderId = 'primary' | 'fallback';

export type PoolReserves = {
  readonly baseAmount: bigint;
  readonly quoteAmount: bigint;
  readonly baseDecimals: number;
  readonly quoteDecimals: number;
};

export type PoolState = {
  readonly venue: VenueId;
  readonly pool: Address;
  readonly baseMint: Address;
  readonly quoteMint: Address;
  readonly slot: bigint;
  readonly reserves: PoolReserves;
};

export type PoolTickV1 = {
  readonly version: 1;
  readonly tsMs: number;
  readonly slot: number | null;
  readonly venue: VenueId;
  readonly pool: Address;
  readonly baseMint: Address;
  readonly quoteMint: Address;
  readonly priceQuotePerBase: number;
  readonly baseReserveUi: number | null;
  readonly quoteReserveUi: number | null;
  readonly stalenessMs: number;
};

export type PoolTick = PoolTickV1;

export type StaleEvent = {
  readonly type: 'stale';
  readonly pool: Address;
  readonly stalenessMs: number;
};

export type GapEvent = {
  readonly type: 'gap';
  readonly pool: Address;
  readonly fromSlot: bigint;
  readonly toSlot: bigint;
};

export type ClosedEvent = {
  readonly type: 'closed';
  readonly pool: Address;
  readonly reason: string;
};

export type MigratedEvent = {
  readonly type: 'migrated';
  readonly fromPool: Address;
  readonly toPool: Address;
  readonly venue: VenueId;
};

export type ProviderSwitchEvent = {
  readonly type: 'providerSwitch';
  readonly from: RpcProviderId;
  readonly to: RpcProviderId;
  readonly reason: string;
};

export type TadpoleEvent =
  StaleEvent | GapEvent | ClosedEvent | MigratedEvent | ProviderSwitchEvent;
