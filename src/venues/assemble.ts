// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import type { PoolState, VenueId } from '../types.js';
import { err, ok, VenueError, type VenueResult } from './errors.js';
import { orientMints } from './orientation.js';
import { applyOrientation, invertPrice, spotPriceQuotePerBase } from './pricing.js';
import type { DecodeContext, PoolDecode } from './types.js';

export async function assemblePool(input: {
  readonly venue: VenueId;
  readonly pool: Address;
  readonly slot: bigint;
  readonly mintA: Address;
  readonly mintB: Address;
  readonly amountA: bigint;
  readonly amountB: bigint;
  readonly complete: boolean;
  readonly context: DecodeContext;
}): Promise<VenueResult<PoolDecode>> {
  try {
    const oriented = orientMints(input.mintA, input.mintB, input.context.orientation);
    const [decimalsA, decimalsB] = await Promise.all([
      input.context.mints.getDecimals(input.mintA),
      input.context.mints.getDecimals(input.mintB),
    ]);
    const reserves = applyOrientation(
      input.amountA,
      input.amountB,
      decimalsA,
      decimalsB,
      oriented.swapped,
    );
    const state: PoolState = {
      venue: input.venue,
      pool: input.pool,
      baseMint: oriented.baseMint,
      quoteMint: oriented.quoteMint,
      slot: input.slot,
      reserves,
    };
    if (input.complete) {
      return ok({ state, complete: true, priceQuotePerBase: null });
    }
    return ok({
      state,
      complete: false,
      priceQuotePerBase: spotPriceQuotePerBase(reserves),
    });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, { venue: input.venue, pool: input.pool }),
      );
    }
    const message = error instanceof Error ? error.message : 'Pool assembly failed';
    return err(new VenueError('decodeFailed', message, { venue: input.venue, pool: input.pool }));
  }
}

export async function assemblePricedPool(input: {
  readonly venue: VenueId;
  readonly pool: Address;
  readonly slot: bigint;
  readonly mintA: Address;
  readonly mintB: Address;
  readonly amountA: bigint;
  readonly amountB: bigint;
  readonly priceMintBPerMintA: (decimalsA: number, decimalsB: number) => number;
  readonly complete: boolean;
  readonly context: DecodeContext;
}): Promise<VenueResult<PoolDecode>> {
  try {
    const oriented = orientMints(input.mintA, input.mintB, input.context.orientation);
    const [decimalsA, decimalsB] = await Promise.all([
      input.context.mints.getDecimals(input.mintA),
      input.context.mints.getDecimals(input.mintB),
    ]);
    const reserves = applyOrientation(
      input.amountA,
      input.amountB,
      decimalsA,
      decimalsB,
      oriented.swapped,
    );
    const state: PoolState = {
      venue: input.venue,
      pool: input.pool,
      baseMint: oriented.baseMint,
      quoteMint: oriented.quoteMint,
      slot: input.slot,
      reserves,
    };
    if (input.complete) {
      return ok({ state, complete: true, priceQuotePerBase: null });
    }
    const priceMintBPerMintA = input.priceMintBPerMintA(decimalsA, decimalsB);
    const priceQuotePerBase = oriented.swapped
      ? invertPrice(priceMintBPerMintA)
      : priceMintBPerMintA;
    return ok({ state, complete: false, priceQuotePerBase });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, { venue: input.venue, pool: input.pool }),
      );
    }
    const message = error instanceof Error ? error.message : 'Pool assembly failed';
    return err(new VenueError('decodeFailed', message, { venue: input.venue, pool: input.pool }));
  }
}

export function catchDecode<T>(venue: VenueId, pool: Address, run: () => T): VenueResult<T> {
  try {
    return ok(run());
  } catch (error) {
    if (error instanceof VenueError) {
      return err(new VenueError(error.code, error.message, { venue, pool }));
    }
    const message = error instanceof Error ? error.message : 'Account decode failed';
    return err(new VenueError('decodeFailed', message, { venue, pool }));
  }
}
