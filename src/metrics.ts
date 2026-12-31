// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import type { Clock } from './rpc/clock.js';
import type {
  CandleEvent,
  ClosedEvent,
  GapEvent,
  MigratedEvent,
  PoolHealth,
  PoolSnapshotEvent,
  PoolState,
  PoolTick,
  StaleEvent,
  VenueId,
} from './types.js';
import {
  estimateConstantProductPriceImpact,
  reserveChange,
  spotPriceQuotePerBase,
} from './venues/pricing.js';
import { VenueError } from './venues/errors.js';

export const POOL_TICK_VERSION = 1 as const;
export const QUOTE_RESERVE_CHANGE_WINDOW_MS = 60_000;
export const STALE_AFTER_MS = 12_000;

export const CONSTANT_PRODUCT_VENUES: ReadonlySet<VenueId> = new Set([
  'raydium-amm-v4',
  'raydium-amm',
  'raydium-cpmm',
  'pump-amm',
]);

export type MetricsClock = Pick<Clock, 'now'>;

export type QuoteReserveSample = {
  readonly tsMs: number;
  readonly quoteReserveUi: number;
};

export type OpenCandle = {
  readonly interval: string;
  readonly startTsMs: number;
  readonly endTsMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  updateCount: number;
};

export type PoolMetricsState = {
  readonly pool: Address;
  venue: VenueId;
  firstObservedTsMs: number | undefined;
  lastObservedTsMs: number | undefined;
  lastSlot: number | null;
  lastState: PoolState | undefined;
  lastPriceQuotePerBase: number | null;
  samples: QuoteReserveSample[];
  candles: Map<string, OpenCandle>;
  closed: boolean;
  migrated: boolean;
  staleEmitted: boolean;
};

export type SnapshotMetricsResult = {
  readonly tick: PoolTick | undefined;
  readonly candles: readonly CandleEvent[];
  readonly gap: GapEvent | undefined;
};

export type FreshnessMetricsResult = {
  readonly tick: PoolTick | undefined;
  readonly stale: StaleEvent | undefined;
};

export type PoolMetrics = {
  applySnapshot(snapshot: PoolSnapshotEvent): SnapshotMetricsResult;
  applyFreshness(pool: Address, nowMs?: number): FreshnessMetricsResult;
  applyClosed(event: ClosedEvent): PoolTick | undefined;
  applyMigrated(event: MigratedEvent): void;
  markResync(pool: Address): void;
  getState(pool: Address): PoolMetricsState | undefined;
  openCandleCount(pool: Address): number;
  pools(): readonly Address[];
};

const INTERVAL_PATTERN = /^([1-9][0-9]*)(s|m|h|d)$/;
const INTERVAL_UNIT_MS: Record<string, number> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

export function isConstantProductVenue(venue: VenueId): boolean {
  return CONSTANT_PRODUCT_VENUES.has(venue);
}

export function uiReserve(raw: bigint, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

export function candleIntervalMs(interval: string): number {
  const match = INTERVAL_PATTERN.exec(interval);
  if (!match) {
    throw new Error(`Invalid candle interval: ${interval}`);
  }
  const amount = Number(match[1]);
  const unit = match[2];
  const unitMs = unit === undefined ? undefined : INTERVAL_UNIT_MS[unit];
  if (unitMs === undefined) {
    throw new Error(`Invalid candle interval: ${interval}`);
  }
  return amount * unitMs;
}

export function healthFromStaleness(stalenessMs: number, closed: boolean): PoolHealth {
  if (closed) return 'closed';
  return stalenessMs > STALE_AFTER_MS ? 'stale' : 'fresh';
}

export function priceImpactCp(
  venue: VenueId,
  reserves: PoolState['reserves'],
  priceQuotePerBase: number | null,
): number | null {
  if (!isConstantProductVenue(venue)) return null;
  if (priceQuotePerBase === null || !Number.isFinite(priceQuotePerBase) || priceQuotePerBase <= 0) {
    return null;
  }
  if (reserves.baseAmount <= 0n || reserves.quoteAmount <= 0n) return null;
  const onePercent = reserves.baseAmount / 100n;
  const baseIn = onePercent < 1n ? 1n : onePercent;
  try {
    return estimateConstantProductPriceImpact({ reserves, baseIn }).priceImpact;
  } catch (error) {
    if (error instanceof VenueError) return null;
    throw error;
  }
}

export function rollingQuoteReserveChange(
  samples: readonly QuoteReserveSample[],
  firstObservedTsMs: number | undefined,
  nowMs: number,
): { net: number | null; abs: number | null } {
  if (
    firstObservedTsMs === undefined ||
    nowMs - firstObservedTsMs < QUOTE_RESERVE_CHANGE_WINDOW_MS
  ) {
    return { net: null, abs: null };
  }
  const windowStart = nowMs - QUOTE_RESERVE_CHANGE_WINDOW_MS;
  const windowSamples = samples.filter((sample) => sample.tsMs >= windowStart);
  if (windowSamples.length === 0) {
    return { net: 0, abs: 0 };
  }
  const oldest = windowSamples[0];
  const newest = windowSamples[windowSamples.length - 1];
  if (!oldest || !newest) {
    return { net: 0, abs: 0 };
  }
  let abs = 0;
  for (let i = 1; i < windowSamples.length; i += 1) {
    const previous = windowSamples[i - 1];
    const current = windowSamples[i];
    if (!previous || !current) continue;
    abs += Math.abs(current.quoteReserveUi - previous.quoteReserveUi);
  }
  return { net: newest.quoteReserveUi - oldest.quoteReserveUi, abs };
}

export function serializeJson(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, nested) =>
      typeof nested === 'bigint' ? nested.toString() : nested,
    ),
  ) as unknown;
}

function emptyState(pool: Address, venue: VenueId): PoolMetricsState {
  return {
    pool,
    venue,
    firstObservedTsMs: undefined,
    lastObservedTsMs: undefined,
    lastSlot: null,
    lastState: undefined,
    lastPriceQuotePerBase: null,
    samples: [],
    candles: new Map(),
    closed: false,
    migrated: false,
    staleEmitted: false,
  };
}

function pruneSamples(samples: QuoteReserveSample[], nowMs: number): void {
  const windowStart = nowMs - QUOTE_RESERVE_CHANGE_WINDOW_MS;
  while (samples.length > 0) {
    const first = samples[0];
    if (!first || first.tsMs >= windowStart) break;
    samples.shift();
  }
}

function resolvePrice(snapshot: PoolSnapshotEvent): number | null {
  if (snapshot.decode.complete) return null;
  if (snapshot.decode.priceQuotePerBase !== null) {
    return snapshot.decode.priceQuotePerBase;
  }
  try {
    return spotPriceQuotePerBase(snapshot.decode.state.reserves);
  } catch (error) {
    if (error instanceof VenueError) return null;
    throw error;
  }
}

function buildTick(input: {
  readonly state: PoolState;
  readonly priceQuotePerBase: number | null;
  readonly previous: PoolState | undefined;
  readonly observationTsMs: number;
  readonly nowMs: number;
  readonly slot: number | null;
  readonly closed: boolean;
  readonly samples: readonly QuoteReserveSample[];
  readonly firstObservedTsMs: number | undefined;
}): PoolTick {
  const stalenessMs = Math.max(0, input.nowMs - input.observationTsMs);
  const rolling = rollingQuoteReserveChange(input.samples, input.firstObservedTsMs, input.nowMs);
  const reserves = input.state.reserves;
  return {
    version: POOL_TICK_VERSION,
    tsMs: input.nowMs,
    slot: input.slot,
    venue: input.state.venue,
    pool: input.state.pool,
    baseMint: input.state.baseMint,
    quoteMint: input.state.quoteMint,
    priceQuotePerBase: input.priceQuotePerBase,
    baseReserve: reserves.baseAmount,
    quoteReserve: reserves.quoteAmount,
    baseDecimals: reserves.baseDecimals,
    quoteDecimals: reserves.quoteDecimals,
    baseReserveUi: uiReserve(reserves.baseAmount, reserves.baseDecimals),
    quoteReserveUi: uiReserve(reserves.quoteAmount, reserves.quoteDecimals),
    stalenessMs,
    health: healthFromStaleness(stalenessMs, input.closed),
    reserveChange: input.previous ? reserveChange(input.previous.reserves, reserves) : null,
    quoteReserveChangeWindowMs: QUOTE_RESERVE_CHANGE_WINDOW_MS,
    quoteReserveChangeNet: rolling.net,
    quoteReserveChangeAbs: rolling.abs,
    priceImpactCp: priceImpactCp(input.state.venue, reserves, input.priceQuotePerBase),
  };
}

function candleEvent(
  pool: Address,
  venue: VenueId,
  slot: number | null,
  tsMs: number,
  candle: OpenCandle,
): CandleEvent {
  return {
    type: 'candle',
    version: 1,
    pool,
    venue,
    slot,
    tsMs,
    interval: candle.interval,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    startTsMs: candle.startTsMs,
    endTsMs: candle.endTsMs,
    updateCount: candle.updateCount,
  };
}

export function createPoolMetrics(options: {
  readonly clock: MetricsClock;
  readonly candleIntervals: readonly string[];
}): PoolMetrics {
  const pools = new Map<Address, PoolMetricsState>();
  const pendingResync = new Set<Address>();
  const intervalMs = new Map(
    options.candleIntervals.map((interval) => [interval, candleIntervalMs(interval)]),
  );

  function stateFor(pool: Address, venue: VenueId): PoolMetricsState {
    const existing = pools.get(pool);
    if (existing) {
      existing.venue = venue;
      return existing;
    }
    const created = emptyState(pool, venue);
    pools.set(pool, created);
    return created;
  }

  function updateCandles(
    state: PoolMetricsState,
    price: number,
    tsMs: number,
    slot: number | null,
  ): CandleEvent[] {
    const events: CandleEvent[] = [];
    for (const interval of options.candleIntervals) {
      const duration = intervalMs.get(interval);
      if (duration === undefined) continue;
      const startTsMs = Math.floor(tsMs / duration) * duration;
      const endTsMs = startTsMs + duration;
      const current = state.candles.get(interval);
      if (!current || tsMs >= current.endTsMs || startTsMs !== current.startTsMs) {
        const opened: OpenCandle = {
          interval,
          startTsMs,
          endTsMs,
          open: price,
          high: price,
          low: price,
          close: price,
          updateCount: 1,
        };
        state.candles.set(interval, opened);
        events.push(candleEvent(state.pool, state.venue, slot, tsMs, opened));
        continue;
      }
      current.high = Math.max(current.high, price);
      current.low = Math.min(current.low, price);
      current.close = price;
      current.updateCount += 1;
      events.push(candleEvent(state.pool, state.venue, slot, tsMs, current));
    }
    return events;
  }

  return {
    applySnapshot(snapshot) {
      const state = stateFor(snapshot.pool, snapshot.venue);
      if (state.closed || state.migrated || snapshot.decode.complete) {
        return { tick: undefined, candles: [], gap: undefined };
      }
      const nowMs = options.clock.now();
      const observationTsMs = snapshot.tsMs;
      let gap: GapEvent | undefined;
      const resync = pendingResync.has(snapshot.pool);
      pendingResync.delete(snapshot.pool);
      const recoveredFromStale = state.staleEmitted;
      if (
        state.lastSlot !== null &&
        (resync || recoveredFromStale || snapshot.slot < state.lastSlot)
      ) {
        gap = {
          type: 'gap',
          version: 1,
          pool: snapshot.pool,
          venue: snapshot.venue,
          slot: snapshot.slot,
          tsMs: nowMs,
          fromSlot: BigInt(state.lastSlot),
          toSlot: BigInt(snapshot.slot),
        };
      }
      const price = resolvePrice(snapshot);
      const poolState = snapshot.decode.state;
      if (state.firstObservedTsMs === undefined) {
        state.firstObservedTsMs = observationTsMs;
      }
      state.lastObservedTsMs = observationTsMs;
      state.lastSlot = snapshot.slot;
      state.staleEmitted = false;
      const quoteReserveUi = uiReserve(
        poolState.reserves.quoteAmount,
        poolState.reserves.quoteDecimals,
      );
      state.samples.push({ tsMs: observationTsMs, quoteReserveUi });
      pruneSamples(state.samples, nowMs);
      const tick = buildTick({
        state: poolState,
        priceQuotePerBase: price,
        previous: state.lastState,
        observationTsMs,
        nowMs,
        slot: snapshot.slot,
        closed: false,
        samples: state.samples,
        firstObservedTsMs: state.firstObservedTsMs,
      });
      state.lastState = poolState;
      state.lastPriceQuotePerBase = price;
      const candles =
        price === null ? [] : updateCandles(state, price, observationTsMs, snapshot.slot);
      return { tick, candles, gap };
    },

    applyFreshness(pool, nowMs = options.clock.now()) {
      const state = pools.get(pool);
      if (
        !state ||
        state.closed ||
        state.migrated ||
        state.lastObservedTsMs === undefined ||
        !state.lastState
      ) {
        return { tick: undefined, stale: undefined };
      }
      const stalenessMs = Math.max(0, nowMs - state.lastObservedTsMs);
      if (stalenessMs <= STALE_AFTER_MS) {
        return { tick: undefined, stale: undefined };
      }
      const tick = buildTick({
        state: state.lastState,
        priceQuotePerBase: state.lastPriceQuotePerBase,
        previous: state.lastState,
        observationTsMs: state.lastObservedTsMs,
        nowMs,
        slot: state.lastSlot,
        closed: false,
        samples: state.samples,
        firstObservedTsMs: state.firstObservedTsMs,
      });
      if (state.staleEmitted) {
        return { tick, stale: undefined };
      }
      state.staleEmitted = true;
      const stale: StaleEvent = {
        type: 'stale',
        version: 1,
        pool: state.pool,
        venue: state.venue,
        slot: state.lastSlot,
        tsMs: nowMs,
        stalenessMs,
      };
      return { tick, stale };
    },

    applyClosed(event) {
      const pool = event.pool;
      const venue = event.venue ?? pools.get(pool)?.venue;
      if (!venue) {
        const existing = pools.get(pool);
        if (existing) existing.closed = true;
        return undefined;
      }
      const state = stateFor(pool, venue);
      state.closed = true;
      if (!state.lastState || state.lastObservedTsMs === undefined) {
        return undefined;
      }
      const nowMs = options.clock.now();
      return buildTick({
        state: state.lastState,
        priceQuotePerBase: state.lastPriceQuotePerBase,
        previous: state.lastState,
        observationTsMs: state.lastObservedTsMs,
        nowMs,
        slot: event.slot ?? state.lastSlot,
        closed: true,
        samples: state.samples,
        firstObservedTsMs: state.firstObservedTsMs,
      });
    },

    applyMigrated(event) {
      const state = stateFor(event.pool, event.venue);
      state.migrated = true;
    },

    markResync(pool) {
      pendingResync.add(pool);
    },

    getState(pool) {
      return pools.get(pool);
    },

    openCandleCount(pool) {
      return pools.get(pool)?.candles.size ?? 0;
    },

    pools() {
      return [...pools.keys()];
    },
  };
}
