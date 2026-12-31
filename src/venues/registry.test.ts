// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { encodePumpfunAccount, PUMPFUN_PROGRAM_ID } from './pumpfun.js';
import { RAYDIUM_CLMM_PROGRAM_ID } from './raydiumClmm.js';
import { createVenueRegistry } from './registry.js';
import { BASE_MINT, contextFor, memoryAccounts, mintEntry, POOL, QUOTE_MINT } from './testkit.js';

describe('venue registry', () => {
  it('routes by owner program id and isolates unknown owners', async () => {
    const registry = createVenueRegistry();
    expect(registry.get(PUMPFUN_PROGRAM_ID)?.venue).toBe('pumpfun');
    expect(registry.get(RAYDIUM_CLMM_PROGRAM_ID)?.venue).toBe('raydium-clmm');

    const unknown = await registry.decode(
      { pool: POOL, owner: BASE_MINT, data: new Uint8Array(8), slot: 1n },
      contextFor(memoryAccounts([])),
    );
    expect(unknown).toMatchObject({ ok: false, error: { code: 'unknownOwner' } });

    const accounts = memoryAccounts([mintEntry(BASE_MINT, 6), mintEntry(QUOTE_MINT, 9)]);
    const decoded = await registry.decode(
      {
        pool: POOL,
        owner: PUMPFUN_PROGRAM_ID,
        data: encodePumpfunAccount({
          virtualTokenReserves: 1_000_000n,
          virtualQuoteReserves: 1_000_000_000n,
        }),
        slot: 2n,
      },
      contextFor(accounts, { baseMint: BASE_MINT }),
    );
    expect(decoded.ok).toBe(true);
  });
});
