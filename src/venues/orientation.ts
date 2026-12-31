// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { address, type Address } from '@solana/kit';
import { VenueError } from './errors.js';
import type { OrientationConfig } from './types.js';

export const WRAPPED_SOL_MINT = address('So11111111111111111111111111111111111111112');
export const USDC_MINT = address('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
export const USDT_MINT = address('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB');

const DEFAULT_QUOTE_MINTS = new Set<Address>([WRAPPED_SOL_MINT, USDC_MINT, USDT_MINT]);

export type OrientedPair = {
  readonly baseMint: Address;
  readonly quoteMint: Address;
  readonly swapped: boolean;
};

export function isDefaultQuoteMint(mint: Address): boolean {
  return DEFAULT_QUOTE_MINTS.has(mint);
}

export function orientMints(
  mintA: Address,
  mintB: Address,
  config: OrientationConfig = {},
): OrientedPair {
  if (mintA === mintB) {
    throw new VenueError('orientationMismatch', 'Pool mints must be distinct');
  }

  const configuredBase = config.baseMint;
  const configuredQuote = config.quoteMint;

  if (configuredBase && configuredQuote) {
    if (
      (configuredBase === mintA && configuredQuote === mintB) ||
      (configuredBase === mintB && configuredQuote === mintA)
    ) {
      return {
        baseMint: configuredBase,
        quoteMint: configuredQuote,
        swapped: configuredBase === mintB,
      };
    }
    throw new VenueError(
      'orientationMismatch',
      'Configured base/quote mints do not match the pool',
    );
  }

  if (configuredBase) {
    if (configuredBase === mintA) {
      return { baseMint: mintA, quoteMint: mintB, swapped: false };
    }
    if (configuredBase === mintB) {
      return { baseMint: mintB, quoteMint: mintA, swapped: true };
    }
    throw new VenueError('orientationMismatch', 'Configured base mint is not in the pool');
  }

  if (configuredQuote) {
    if (configuredQuote === mintB) {
      return { baseMint: mintA, quoteMint: mintB, swapped: false };
    }
    if (configuredQuote === mintA) {
      return { baseMint: mintB, quoteMint: mintA, swapped: true };
    }
    throw new VenueError('orientationMismatch', 'Configured quote mint is not in the pool');
  }

  const aQuote = isDefaultQuoteMint(mintA);
  const bQuote = isDefaultQuoteMint(mintB);
  if (aQuote && !bQuote) {
    return { baseMint: mintB, quoteMint: mintA, swapped: true };
  }
  return { baseMint: mintA, quoteMint: mintB, swapped: false };
}
