// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { VenueError } from './errors.js';
import { orientMints } from './orientation.js';
import { BASE_MINT, QUOTE_MINT, USDC } from './testkit.js';

describe('orientMints', () => {
  it('treats SOL as quote by default', () => {
    expect(orientMints(QUOTE_MINT, BASE_MINT)).toEqual({
      baseMint: BASE_MINT,
      quoteMint: QUOTE_MINT,
      swapped: true,
    });
  });

  it('honors configured base and quote mints', () => {
    expect(orientMints(BASE_MINT, USDC, { baseMint: USDC, quoteMint: BASE_MINT })).toEqual({
      baseMint: USDC,
      quoteMint: BASE_MINT,
      swapped: true,
    });
  });

  it('rejects configured mints that are not in the pool', () => {
    expect(() => orientMints(BASE_MINT, QUOTE_MINT, { quoteMint: USDC })).toThrow(VenueError);
  });
});
