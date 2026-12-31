// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { encodePumpfunAccount, PUMPFUN_PROGRAM_ID, pumpfunAdapter } from './pumpfun.js';
import {
  BASE_MINT,
  contextFor,
  memoryAccounts,
  mintEntry,
  POOL,
  QUOTE_MINT,
  USDC,
} from './testkit.js';

describe('pump.fun adapter', () => {
  it('prices from virtual reserves with 6 and 9 decimals', async () => {
    const accounts = memoryAccounts([mintEntry(BASE_MINT, 6), mintEntry(QUOTE_MINT, 9)]);
    const data = encodePumpfunAccount({
      virtualTokenReserves: 2_000_000n,
      virtualQuoteReserves: 4_000_000_000n,
    });
    const decoded = await pumpfunAdapter.decode(
      { pool: POOL, owner: PUMPFUN_PROGRAM_ID, data, slot: 8n },
      contextFor(accounts, { baseMint: BASE_MINT }),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.complete).toBe(false);
    expect(decoded.value.priceQuotePerBase).toBe(2);
  });

  it('marks a complete curve so later code can stop pricing', async () => {
    const accounts = memoryAccounts([mintEntry(BASE_MINT, 6), mintEntry(QUOTE_MINT, 9)]);
    const data = encodePumpfunAccount({
      virtualTokenReserves: 2_000_000n,
      virtualQuoteReserves: 4_000_000_000n,
      complete: true,
    });
    const decoded = await pumpfunAdapter.decode(
      { pool: POOL, owner: PUMPFUN_PROGRAM_ID, data, slot: 8n },
      contextFor(accounts, { baseMint: BASE_MINT }),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.complete).toBe(true);
    expect(decoded.value.priceQuotePerBase).toBeNull();
  });

  it('uses an appended non-SOL quote mint and swapped orientation', async () => {
    const accounts = memoryAccounts([mintEntry(BASE_MINT, 6), mintEntry(USDC, 6)]);
    const data = encodePumpfunAccount({
      virtualTokenReserves: 1_000_000n,
      virtualQuoteReserves: 3_000_000n,
      quoteMint: USDC,
    });
    const decoded = await pumpfunAdapter.decode(
      { pool: POOL, owner: PUMPFUN_PROGRAM_ID, data, slot: 8n },
      contextFor(accounts, { baseMint: USDC, quoteMint: BASE_MINT }),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.state.baseMint).toBe(USDC);
    expect(decoded.value.priceQuotePerBase).toBeCloseTo(1 / 3);
  });

  it('returns typed errors for missing mint, wrong owner, discriminator, and truncated data', async () => {
    const data = encodePumpfunAccount({
      virtualTokenReserves: 1n,
      virtualQuoteReserves: 1n,
    });
    const accounts = memoryAccounts([]);
    expect(
      await pumpfunAdapter.decode(
        { pool: POOL, owner: PUMPFUN_PROGRAM_ID, data, slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'missingMint' } });

    expect(
      await pumpfunAdapter.decode(
        { pool: POOL, owner: BASE_MINT, data, slot: 1n },
        contextFor(accounts, { baseMint: BASE_MINT }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'unknownOwner' } });

    const bad = data.slice();
    bad[1] = 0;
    expect(
      await pumpfunAdapter.decode(
        { pool: POOL, owner: PUMPFUN_PROGRAM_ID, data: bad, slot: 1n },
        contextFor(accounts, { baseMint: BASE_MINT }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'wrongDiscriminator' } });

    expect(
      await pumpfunAdapter.decode(
        { pool: POOL, owner: PUMPFUN_PROGRAM_ID, data: data.subarray(0, 9), slot: 1n },
        contextFor(accounts, { baseMint: BASE_MINT }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'truncatedData' } });
  });
});
