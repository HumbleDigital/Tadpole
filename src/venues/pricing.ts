// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { PoolReserves } from '../types.js';
import { VenueError } from './errors.js';

export type ReserveChange = {
  readonly kind: 'reserveChange';
  readonly baseDelta: bigint;
  readonly quoteDelta: bigint;
};

export type ConstantProductImpact = {
  readonly amountOut: bigint;
  readonly executionPriceQuotePerBase: number;
  readonly priceImpact: number;
};

function uiAmount(raw: bigint, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

export function spotPriceQuotePerBase(reserves: PoolReserves): number {
  if (reserves.baseAmount <= 0n || reserves.quoteAmount <= 0n) {
    throw new VenueError('zeroReserve', 'Spot price requires positive base and quote reserves');
  }
  const baseUi = uiAmount(reserves.baseAmount, reserves.baseDecimals);
  const quoteUi = uiAmount(reserves.quoteAmount, reserves.quoteDecimals);
  if (baseUi === 0) {
    throw new VenueError('zeroReserve', 'Spot price requires positive base and quote reserves');
  }
  return quoteUi / baseUi;
}

export function reserveChange(previous: PoolReserves, next: PoolReserves): ReserveChange {
  return {
    kind: 'reserveChange',
    baseDelta: next.baseAmount - previous.baseAmount,
    quoteDelta: next.quoteAmount - previous.quoteAmount,
  };
}

export function estimateConstantProductPriceImpact(input: {
  readonly reserves: PoolReserves;
  readonly baseIn: bigint;
}): ConstantProductImpact {
  const { reserves, baseIn } = input;
  if (baseIn <= 0n) {
    throw new VenueError('zeroReserve', 'Price-impact estimate requires a positive base input');
  }
  if (reserves.baseAmount <= 0n || reserves.quoteAmount <= 0n) {
    throw new VenueError('zeroReserve', 'Price-impact estimate requires positive reserves');
  }
  const amountOut = (reserves.quoteAmount * baseIn) / (reserves.baseAmount + baseIn);
  const spot = spotPriceQuotePerBase(reserves);
  const executionPriceQuotePerBase =
    uiAmount(amountOut, reserves.quoteDecimals) / uiAmount(baseIn, reserves.baseDecimals);
  const priceImpact = spot === 0 ? 0 : (spot - executionPriceQuotePerBase) / spot;
  return { amountOut, executionPriceQuotePerBase, priceImpact };
}

export function applyOrientation(
  mintAAmount: bigint,
  mintBAmount: bigint,
  mintADecimals: number,
  mintBDecimals: number,
  swapped: boolean,
): PoolReserves {
  if (swapped) {
    return {
      baseAmount: mintBAmount,
      quoteAmount: mintAAmount,
      baseDecimals: mintBDecimals,
      quoteDecimals: mintADecimals,
    };
  }
  return {
    baseAmount: mintAAmount,
    quoteAmount: mintBAmount,
    baseDecimals: mintADecimals,
    quoteDecimals: mintBDecimals,
  };
}
