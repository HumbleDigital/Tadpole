// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { VenueError } from './errors.js';
import {
  DLMM_PRICE_RELATIVE_TOLERANCE,
  dlmmPriceYPerX,
  estimateConstantProductPriceImpact,
  priceFromSqrtPriceX64,
  reserveChange,
  spotPriceQuotePerBase,
} from './pricing.js';

describe('pricing helpers', () => {
  it('computes decimal-adjusted quote per base', () => {
    const price = spotPriceQuotePerBase({
      baseAmount: 2_000_000n,
      quoteAmount: 4_000_000_000n,
      baseDecimals: 6,
      quoteDecimals: 9,
    });
    expect(price).toBe(2);
  });

  it('labels reserve deltas as reserve changes', () => {
    const change = reserveChange(
      { baseAmount: 10n, quoteAmount: 20n, baseDecimals: 0, quoteDecimals: 0 },
      { baseAmount: 7n, quoteAmount: 26n, baseDecimals: 0, quoteDecimals: 0 },
    );
    expect(change).toEqual({ kind: 'reserveChange', baseDelta: -3n, quoteDelta: 6n });
  });

  it('estimates constant-product impact for a base sale', () => {
    const impact = estimateConstantProductPriceImpact({
      reserves: { baseAmount: 100n, quoteAmount: 100n, baseDecimals: 0, quoteDecimals: 0 },
      baseIn: 100n,
    });
    expect(impact.amountOut).toBe(50n);
    expect(impact.executionPriceQuotePerBase).toBe(0.5);
    expect(impact.priceImpact).toBe(0.5);
  });

  it('converts Q64.64 sqrt prices with decimal adjustment', () => {
    const price = priceFromSqrtPriceX64(2n << 64n, 6, 9);
    expect(price).toBeCloseTo(0.004);
  });

  it('computes DLMM bin prices within the documented tolerance', () => {
    const price = dlmmPriceYPerX(-760, 25);
    const expected = (1 + 25 / 10_000) ** -760;
    expect(Math.abs(price - expected) / expected).toBeLessThan(DLMM_PRICE_RELATIVE_TOLERANCE);
  });

  it('rejects zero reserves and non-positive input', () => {
    expect(() =>
      spotPriceQuotePerBase({
        baseAmount: 0n,
        quoteAmount: 1n,
        baseDecimals: 0,
        quoteDecimals: 0,
      }),
    ).toThrow(VenueError);
    expect(() =>
      estimateConstantProductPriceImpact({
        reserves: { baseAmount: 1n, quoteAmount: 1n, baseDecimals: 0, quoteDecimals: 0 },
        baseIn: 0n,
      }),
    ).toThrow(VenueError);
  });
});
