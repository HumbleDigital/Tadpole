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

const Q64 = 1n << 64n;
const Q128 = 1n << 128n;
const PRICE_OUTPUT_SCALE = 10n ** 18n;

/** Relative tolerance when comparing DLMM prices to `(1 + binStep/10000)^activeId`. */
export const DLMM_PRICE_RELATIVE_TOLERANCE = 1e-12;

function pow10(exponent: number): bigint {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 36) {
    throw new VenueError('decodeFailed', `Unsupported decimal exponent ${exponent}`);
  }
  return 10n ** BigInt(exponent);
}

function scaledRatioToNumber(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n || numerator <= 0n) {
    throw new VenueError('zeroReserve', 'Spot price requires a positive price state');
  }
  const scaled = (numerator * PRICE_OUTPUT_SCALE) / denominator;
  const price = Number(scaled) / Number(PRICE_OUTPUT_SCALE);
  if (!Number.isFinite(price) || price <= 0) {
    throw new VenueError('decodeFailed', 'Computed spot price is not a finite positive number');
  }
  return price;
}

export function uiPriceFromRawRatio(
  rawQuotePerBaseNumerator: bigint,
  rawQuotePerBaseDenominator: bigint,
  baseDecimals: number,
  quoteDecimals: number,
): number {
  return scaledRatioToNumber(
    rawQuotePerBaseNumerator * pow10(baseDecimals),
    rawQuotePerBaseDenominator * pow10(quoteDecimals),
  );
}

export function priceFromSqrtPriceX64(
  sqrtPriceX64: bigint,
  mintADecimals: number,
  mintBDecimals: number,
): number {
  if (sqrtPriceX64 <= 0n) {
    throw new VenueError('zeroReserve', 'Spot price requires a positive sqrt price');
  }
  return uiPriceFromRawRatio(sqrtPriceX64 * sqrtPriceX64, Q128, mintADecimals, mintBDecimals);
}

function mulQ64(left: bigint, right: bigint): bigint {
  return (left * right) >> 64n;
}

function powQ64(baseQ64: bigint, exponent: number): bigint {
  let result = Q64;
  let base = baseQ64;
  let remaining = exponent;
  while (remaining > 0) {
    if ((remaining & 1) === 1) {
      result = mulQ64(result, base);
    }
    remaining >>= 1;
    if (remaining > 0) {
      base = mulQ64(base, base);
    }
  }
  return result;
}

export function dlmmPriceQ64(activeId: number, binStep: number): bigint {
  if (!Number.isInteger(activeId) || !Number.isInteger(binStep) || binStep <= 0) {
    throw new VenueError('decodeFailed', 'DLMM bin step and active id must be valid integers');
  }
  const stepQ64 = (BigInt(10_000 + binStep) << 64n) / 10_000n;
  const absId = Math.abs(activeId);
  const powered = powQ64(stepQ64, absId);
  if (powered === 0n) {
    throw new VenueError('decodeFailed', 'DLMM price underflowed the Q64.64 scale');
  }
  return activeId >= 0 ? powered : (Q64 * Q64) / powered;
}

export function dlmmPriceYPerX(activeId: number, binStep: number): number {
  return scaledRatioToNumber(dlmmPriceQ64(activeId, binStep), Q64);
}

export function dlmmUiPriceYPerX(
  activeId: number,
  binStep: number,
  decimalsX: number,
  decimalsY: number,
): number {
  return uiPriceFromRawRatio(dlmmPriceQ64(activeId, binStep), Q64, decimalsX, decimalsY);
}

export function invertPrice(price: number): number {
  if (!Number.isFinite(price) || price <= 0) {
    throw new VenueError('zeroReserve', 'Spot price requires a positive price state');
  }
  return 1 / price;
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
