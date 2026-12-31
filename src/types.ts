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

export type ReserveChange = {
  readonly kind: 'reserveChange';
  readonly baseDelta: bigint;
  readonly quoteDelta: bigint;
};

export type PoolTickV1 = {
  readonly version: 1;
  readonly tsMs: number;
  readonly slot: number | null;
  readonly venue: VenueId;
  readonly pool: Address;
  readonly baseMint: Address;
  readonly quoteMint: Address;
  readonly priceQuotePerBase: number | null;
  readonly baseReserve: bigint;
  readonly quoteReserve: bigint;
  readonly baseDecimals: number;
  readonly quoteDecimals: number;
  readonly baseReserveUi: number | null;
  readonly quoteReserveUi: number | null;
  readonly stalenessMs: number;
  readonly reserveChange: ReserveChange | null;
};

export type PoolTick = PoolTickV1;

export type EventCommon = {
  readonly version: 1;
  readonly pool: Address | null;
  readonly venue: VenueId | null;
  readonly slot: number | null;
  readonly tsMs: number;
};

export type StaleEvent = EventCommon & {
  readonly type: 'stale';
  readonly pool: Address;
  readonly venue: VenueId;
  readonly stalenessMs: number;
};

export type GapEvent = EventCommon & {
  readonly type: 'gap';
  readonly pool: Address;
  readonly venue: VenueId;
  readonly fromSlot: bigint;
  readonly toSlot: bigint;
};

export type ClosedEvent = EventCommon & {
  readonly type: 'closed';
  readonly pool: Address;
  readonly venue: VenueId | null;
  readonly reason: string;
};

export type ErrorEvent = EventCommon & {
  readonly type: 'error';
  readonly pool: Address;
  readonly venue: VenueId | null;
  readonly reason: string;
};

export type MigratedEvent = EventCommon & {
  readonly type: 'migrated';
  readonly pool: Address;
  readonly fromPool: Address;
  readonly toPool: Address | null;
  readonly venue: VenueId;
};

export type ProviderSwitchEvent = EventCommon & {
  readonly type: 'providerSwitch';
  readonly pool: null;
  readonly venue: null;
  readonly slot: null;
  readonly from: RpcProviderId;
  readonly to: RpcProviderId;
  readonly reason: string;
};

export type PoolSnapshotEvent = {
  readonly type: 'snapshot';
  readonly version: 1;
  readonly pool: Address;
  readonly venue: VenueId;
  readonly slot: number;
  readonly tsMs: number;
  readonly decode: {
    readonly state: PoolState;
    readonly complete: boolean;
    readonly priceQuotePerBase: number | null;
  };
};

export type TadpoleEvent =
  StaleEvent | GapEvent | ClosedEvent | MigratedEvent | ProviderSwitchEvent | ErrorEvent;

export type RecordHeader = {
  readonly format: 'tadpole-record';
  readonly version: 1;
  readonly created: string;
  readonly tadpoleVersion: string;
};

export type RecordAccountUpdate = {
  readonly type: 'accountUpdate';
  readonly pool: Address;
  readonly account: Address;
  readonly owner: Address;
  readonly slot: number;
  readonly lamports: string;
  readonly executable: boolean;
  readonly data: string;
};

export type RecordLifecycleEvent = {
  readonly type: 'closed' | 'migrated';
  readonly pool: Address;
  readonly venue: VenueId;
  readonly slot: number | null;
  readonly tsMs: number;
  readonly reason?: string;
  readonly fromPool?: Address;
  readonly toPool?: Address;
};
