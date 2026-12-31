// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import { err, VenueError, type VenueResult } from './errors.js';
import { meteoraCurveAdapter } from './meteoraCurve.js';
import { meteoraDammV2Adapter } from './meteoraDammV2.js';
import { meteoraDlmmAdapter } from './meteoraDlmm.js';
import { pumpAmmAdapter } from './pumpAmm.js';
import { pumpfunAdapter } from './pumpfun.js';
import { raydiumAmmV4Adapter } from './raydiumAmmV4.js';
import { raydiumClmmAdapter } from './raydiumClmm.js';
import { raydiumCpmmAdapter } from './raydiumCpmm.js';
import { raydiumLaunchlabAdapter } from './raydiumLaunchlab.js';
import type { DecodeContext, PoolAccountInput, PoolDecode, VenueAdapter } from './types.js';

export const DEFAULT_VENUE_ADAPTERS: readonly VenueAdapter[] = [
  raydiumAmmV4Adapter,
  raydiumCpmmAdapter,
  pumpAmmAdapter,
  pumpfunAdapter,
  raydiumClmmAdapter,
  meteoraDammV2Adapter,
  meteoraDlmmAdapter,
  raydiumLaunchlabAdapter,
  meteoraCurveAdapter,
];

export type VenueRegistry = {
  readonly adapters: ReadonlyMap<Address, VenueAdapter>;
  get(programId: Address): VenueAdapter | undefined;
  decode(input: PoolAccountInput, context: DecodeContext): Promise<VenueResult<PoolDecode>>;
};

export function createVenueRegistry(
  adapters: readonly VenueAdapter[] = DEFAULT_VENUE_ADAPTERS,
): VenueRegistry {
  const map = new Map<Address, VenueAdapter>();
  for (const adapter of adapters) {
    map.set(adapter.programId, adapter);
  }
  return {
    adapters: map,
    get(programId) {
      return map.get(programId);
    },
    async decode(input, context) {
      const adapter = map.get(input.owner);
      if (!adapter) {
        return err(
          new VenueError('unknownOwner', `No venue adapter for owner ${input.owner}`, {
            pool: input.pool,
          }),
        );
      }
      return adapter.decode(input, context);
    },
  };
}
