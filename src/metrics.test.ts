// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { address, type Address } from '@solana/kit';
import { describe, expect, it } from 'vitest';
import {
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
} from './metrics.js';
import { estimateConstantProductPriceImpact } from './venues/pricing.js';
import { BASE_MINT, POOL, QUOTE_MINT } from './venues/testkit.js';
import type { PoolSnapshotEvent, PoolTick, VenueId } from './types.js';

const POOL_B = address('4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi');

function clockAt(start = 1_000) {
  let now = start;
  return {
    now: () => now,
    set(value: number) {
      now = value;
    },
    advance(ms: number) {
      now += ms;
    },
  };
}

function snapshot(overrides: {
  pool?: Address;
  venue?: VenueId;
  slot?: number;
  tsMs?: number;
  baseAmount?: bigint;
  quoteAmount?: bigint;
  priceQuotePerBase?: number | null;
  complete?: boolean;
}): PoolSnapshotEvent {
  const venue = overrides.venue ?? 'raydium-cpmm';
  const pool = overrides.pool ?? POOL;
  const baseAmount = overrides.baseAmount ?? 2_000_000n;
  const quoteAmount = overrides.quoteAmount ?? 4_000_000_000n;
  return {
    type: 'snapshot',
    version: 1,
    pool,
    venue,
    slot: overrides.slot ?? 10,
    tsMs: overrides.tsMs ?? 1_000,
    decode: {
      complete: overrides.complete ?? false,
      priceQuotePerBase:
        overrides.priceQuotePerBase === undefined ? 2 : overrides.priceQuotePerBase,
      state: {
        venue,
        pool,
        baseMint: BASE_MINT,
        quoteMint: QUOTE_MINT,
        slot: BigInt(overrides.slot ?? 10),
        reserves: {
          baseAmount,
          quoteAmount,
          baseDecimals: 6,
          quoteDecimals: 9,
        },
      },
    },
  };
}

describe('metrics helpers', () => {
  it('converts raw reserves to UI units', () => {
    expect(uiReserve(2_000_000n, 6)).toBe(2);
    expect(uiReserve(4_000_000_000n, 9)).toBe(4);
  });

  it('parses configured candle intervals', () => {
    expect(candleIntervalMs('15s')).toBe(15_000);
    expect(candleIntervalMs('1m')).toBe(60_000);
    expect(candleIntervalMs('2h')).toBe(7_200_000);
    expect(candleIntervalMs('1d')).toBe(86_400_000);
    expect(() => candleIntervalMs('1w')).toThrow(/Invalid candle interval/);
  });

  it('labels health from staleness and closed state', () => {
    expect(healthFromStaleness(0, false)).toBe('fresh');
    expect(healthFromStaleness(STALE_AFTER_MS, false)).toBe('fresh');
    expect(healthFromStaleness(STALE_AFTER_MS + 1, false)).toBe('stale');
    expect(healthFromStaleness(0, true)).toBe('closed');
  });

  it('identifies constant-product venues from the contract', () => {
    expect(isConstantProductVenue('raydium-cpmm')).toBe(true);
    expect(isConstantProductVenue('raydium-amm-v4')).toBe(true);
    expect(isConstantProductVenue('raydium-amm')).toBe(true);
    expect(isConstantProductVenue('pump-amm')).toBe(true);
    expect(isConstantProductVenue('raydium-clmm')).toBe(false);
    expect(isConstantProductVenue('pumpfun')).toBe(false);
  });
});

describe('priceImpactCp', () => {
  const reserves = {
    baseAmount: 10_000n,
    quoteAmount: 20_000n,
    baseDecimals: 0,
    quoteDecimals: 0,
  };

  it('uses the venues helper for a 1 percent base sale with no fee', () => {
    const expected = estimateConstantProductPriceImpact({
      reserves,
      baseIn: 100n,
    }).priceImpact;
    expect(priceImpactCp('raydium-cpmm', reserves, 2)).toBe(expected);
  });

  it('sells at least 1 raw base unit when 1 percent rounds down to zero', () => {
    const small = { ...reserves, baseAmount: 50n, quoteAmount: 50n };
    const expected = estimateConstantProductPriceImpact({
      reserves: small,
      baseIn: 1n,
    }).priceImpact;
    expect(priceImpactCp('pump-amm', small, 1)).toBe(expected);
  });

  it('returns null for non-constant-product venues and unpriced pools', () => {
    expect(priceImpactCp('meteora-dlmm', reserves, 2)).toBeNull();
    expect(priceImpactCp('raydium-cpmm', reserves, null)).toBeNull();
    expect(priceImpactCp('raydium-cpmm', { ...reserves, baseAmount: 0n }, 2)).toBeNull();
  });
});

describe('rolling quote reserve change', () => {
  it('stays null until the 60s window is filled', () => {
    const samples = [
      { tsMs: 0, quoteReserveUi: 10 },
      { tsMs: 30_000, quoteReserveUi: 12 },
    ];
    expect(rollingQuoteReserveChange(samples, 0, 59_999)).toEqual({ net: null, abs: null });
  });

  it('computes net and absolute quote reserve change after the window fills', () => {
    const samples = [
      { tsMs: 0, quoteReserveUi: 10 },
      { tsMs: 20_000, quoteReserveUi: 13 },
      { tsMs: 40_000, quoteReserveUi: 11 },
      { tsMs: 60_000, quoteReserveUi: 15 },
    ];
    expect(rollingQuoteReserveChange(samples, 0, 60_000)).toEqual({ net: 5, abs: 9 });
    expect(QUOTE_RESERVE_CHANGE_WINDOW_MS).toBe(60_000);
  });
});

describe('createPoolMetrics', () => {
  it('builds a versioned tick with contract fields from a consistent snapshot', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    const result = metrics.applySnapshot(snapshot({}));
    const tick = result.tick;
    expect(tick).toMatchObject({
      version: 1,
      tsMs: 1_000,
      slot: 10,
      venue: 'raydium-cpmm',
      pool: POOL,
      baseMint: BASE_MINT,
      quoteMint: QUOTE_MINT,
      priceQuotePerBase: 2,
      baseReserve: 2_000_000n,
      quoteReserve: 4_000_000_000n,
      baseDecimals: 6,
      quoteDecimals: 9,
      baseReserveUi: 2,
      quoteReserveUi: 4,
      stalenessMs: 0,
      health: 'fresh',
      reserveChange: null,
      quoteReserveChangeWindowMs: 60_000,
      quoteReserveChangeNet: null,
      quoteReserveChangeAbs: null,
    } satisfies Partial<PoolTick>);
    expect(tick?.priceImpactCp).not.toBeNull();
    expect(result.candles).toHaveLength(1);
    expect(result.candles[0]).toMatchObject({
      type: 'candle',
      interval: '1m',
      open: 2,
      high: 2,
      low: 2,
      close: 2,
      updateCount: 1,
    });
  });

  it('records reserveChange on later ticks and fills the rolling window', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    metrics.applySnapshot(snapshot({ tsMs: 1_000, quoteAmount: 4_000_000_000n }));
    clock.set(31_000);
    const mid = metrics.applySnapshot(
      snapshot({ slot: 11, tsMs: 31_000, quoteAmount: 5_000_000_000n, priceQuotePerBase: 2.5 }),
    );
    expect(mid.tick?.reserveChange).toEqual({
      kind: 'reserveChange',
      baseDelta: 0n,
      quoteDelta: 1_000_000_000n,
    });
    expect(mid.tick?.quoteReserveChangeNet).toBeNull();
    clock.set(61_000);
    const filled = metrics.applySnapshot(
      snapshot({ slot: 12, tsMs: 61_000, quoteAmount: 3_000_000_000n, priceQuotePerBase: 1.5 }),
    );
    expect(filled.tick?.quoteReserveChangeNet).toBe(-1);
    expect(filled.tick?.quoteReserveChangeAbs).toBe(3);
  });

  it('returns null rolling metrics when the window is filled but empty', () => {
    expect(rollingQuoteReserveChange([], 0, 60_000)).toEqual({ net: 0, abs: 0 });
    expect(rollingQuoteReserveChange([{ tsMs: 0, quoteReserveUi: 1 }], undefined, 60_000)).toEqual({
      net: null,
      abs: null,
    });
  });

  it('returns null priceImpactCp for non-finite prices and zero quote reserves', () => {
    const reserves = {
      baseAmount: 10_000n,
      quoteAmount: 20_000n,
      baseDecimals: 0,
      quoteDecimals: 0,
    };
    expect(priceImpactCp('raydium-cpmm', reserves, Number.NaN)).toBeNull();
    expect(priceImpactCp('raydium-cpmm', { ...reserves, quoteAmount: 0n }, 2)).toBeNull();
  });

  it('returns null priceImpactCp for non-constant-product snapshots', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    const result = metrics.applySnapshot(
      snapshot({ venue: 'meteora-dlmm', priceQuotePerBase: 0.25 }),
    );
    expect(result.tick?.priceImpactCp).toBeNull();
    expect(result.tick?.priceQuotePerBase).toBe(0.25);
  });

  it('computes spot price from reserves when the snapshot omits it', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    const result = metrics.applySnapshot(snapshot({ priceQuotePerBase: null }));
    expect(result.tick?.priceQuotePerBase).toBe(2);
  });

  it('emits a null price and no candle when the pool cannot be priced', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    const result = metrics.applySnapshot(
      snapshot({ baseAmount: 0n, quoteAmount: 0n, priceQuotePerBase: null }),
    );
    expect(result.tick?.priceQuotePerBase).toBeNull();
    expect(result.tick?.priceImpactCp).toBeNull();
    expect(result.candles).toHaveLength(0);
  });

  it('updates candle OHLC and rolls to the next interval', () => {
    const clock = clockAt(0);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    clock.set(1_000);
    metrics.applySnapshot(snapshot({ tsMs: 1_000, priceQuotePerBase: 2 }));
    clock.set(2_000);
    const up = metrics.applySnapshot(snapshot({ slot: 11, tsMs: 2_000, priceQuotePerBase: 3 }));
    expect(up.candles[0]).toMatchObject({ open: 2, high: 3, low: 2, close: 3, updateCount: 2 });
    clock.set(3_000);
    const down = metrics.applySnapshot(snapshot({ slot: 12, tsMs: 3_000, priceQuotePerBase: 1 }));
    expect(down.candles[0]).toMatchObject({ open: 2, high: 3, low: 1, close: 1, updateCount: 3 });
    clock.set(60_000);
    const rolled = metrics.applySnapshot(
      snapshot({ slot: 13, tsMs: 60_000, priceQuotePerBase: 4 }),
    );
    expect(rolled.candles[0]).toMatchObject({
      open: 4,
      high: 4,
      low: 4,
      close: 4,
      startTsMs: 60_000,
      endTsMs: 120_000,
      updateCount: 1,
    });
    expect(metrics.openCandleCount(POOL)).toBe(1);
  });

  it('keeps one open candle per interval per pool', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['15s', '1m'] });
    metrics.applySnapshot(snapshot({ tsMs: 1_000 }));
    metrics.applySnapshot(snapshot({ pool: POOL_B, tsMs: 1_000, slot: 10 }));
    expect(metrics.openCandleCount(POOL)).toBe(2);
    expect(metrics.openCandleCount(POOL_B)).toBe(2);
    clock.set(20_000);
    metrics.applySnapshot(snapshot({ slot: 11, tsMs: 20_000, priceQuotePerBase: 2.5 }));
    expect(metrics.openCandleCount(POOL)).toBe(2);
  });

  it('emits stale health on a freshness tick after the gate', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    metrics.applySnapshot(snapshot({ tsMs: 1_000 }));
    clock.set(1_000 + STALE_AFTER_MS);
    expect(metrics.applyFreshness(POOL).stale).toBeUndefined();
    clock.set(1_000 + STALE_AFTER_MS + 1);
    const freshness = metrics.applyFreshness(POOL);
    expect(freshness.stale).toMatchObject({
      type: 'stale',
      pool: POOL,
      stalenessMs: STALE_AFTER_MS + 1,
    });
    expect(freshness.tick?.health).toBe('stale');
    expect(metrics.applyFreshness(POOL).stale).toBeUndefined();
  });

  it('emits a gap after resync or stale recovery', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    metrics.applySnapshot(snapshot({ slot: 10, tsMs: 1_000 }));
    metrics.markResync(POOL);
    clock.set(2_000);
    const resync = metrics.applySnapshot(snapshot({ slot: 10, tsMs: 2_000 }));
    expect(resync.gap).toMatchObject({ type: 'gap', fromSlot: 10n, toSlot: 10n });
    clock.set(3_000);
    const regressed = metrics.applySnapshot(snapshot({ slot: 9, tsMs: 3_000 }));
    expect(regressed.gap).toMatchObject({ type: 'gap', fromSlot: 10n, toSlot: 9n });
    clock.set(3_000 + STALE_AFTER_MS + 1);
    metrics.applyFreshness(POOL);
    clock.set(20_000);
    const recovered = metrics.applySnapshot(snapshot({ slot: 18, tsMs: 20_000 }));
    expect(recovered.gap).toMatchObject({ type: 'gap', fromSlot: 9n, toSlot: 18n });
  });

  it('stops ticks after migrate and marks closed health', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    metrics.applySnapshot(snapshot({}));
    metrics.applyMigrated({
      type: 'migrated',
      version: 1,
      pool: POOL,
      venue: 'pump-amm',
      slot: 11,
      tsMs: 2_000,
      fromPool: POOL,
      toPool: null,
    });
    expect(metrics.applySnapshot(snapshot({ slot: 12, tsMs: 3_000 })).tick).toBeUndefined();

    const other = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    other.applySnapshot(snapshot({}));
    const closedTick = other.applyClosed({
      type: 'closed',
      version: 1,
      pool: POOL,
      venue: 'raydium-cpmm',
      slot: 12,
      tsMs: 4_000,
      reason: 'pool account is closed',
    });
    expect(closedTick?.health).toBe('closed');
    expect(other.applySnapshot(snapshot({ slot: 13 })).tick).toBeUndefined();
    expect(
      other.applyClosed({
        type: 'closed',
        version: 1,
        pool: POOL_B,
        venue: null,
        slot: null,
        tsMs: 5_000,
        reason: 'missing',
      }),
    ).toBeUndefined();
    expect(metrics.applyFreshness(POOL).tick).toBeUndefined();
    expect(metrics.getState(POOL)?.migrated).toBe(true);
    expect(metrics.pools()).toContain(POOL);
  });

  it('serializes raw reserves and gap slots as integer strings', () => {
    const clock = clockAt(1_000);
    const metrics = createPoolMetrics({ clock, candleIntervals: ['1m'] });
    const tick = metrics.applySnapshot(snapshot({})).tick;
    const json = serializeJson(tick) as Record<string, unknown>;
    expect(json.baseReserve).toBe('2000000');
    expect(json.quoteReserve).toBe('4000000000');
    const gap = serializeJson({ fromSlot: 10n, toSlot: 12n }) as Record<string, unknown>;
    expect(gap).toEqual({ fromSlot: '10', toSlot: '12' });
  });
});
