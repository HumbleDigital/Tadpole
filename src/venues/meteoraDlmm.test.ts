// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import {
  encodeMeteoraDlmmAccount,
  METEORA_DLMM_PROGRAM_ID,
  meteoraDlmmAdapter,
} from './meteoraDlmm.js';
import { DLMM_PRICE_RELATIVE_TOLERANCE, dlmmPriceYPerX } from './pricing.js';
import {
  BASE_MINT,
  BASE_VAULT,
  contextFor,
  memoryAccounts,
  mintEntry,
  POOL,
  QUOTE_MINT,
  QUOTE_VAULT,
  TOKEN_2022_PROGRAM_ID,
  vaultEntry,
} from './testkit.js';

function poolData(activeId = 0, binStep = 25) {
  return encodeMeteoraDlmmAccount({
    tokenXMint: BASE_MINT,
    tokenYMint: QUOTE_MINT,
    reserveX: BASE_VAULT,
    reserveY: QUOTE_VAULT,
    activeId,
    binStep,
  });
}

describe('meteora DLMM adapter', () => {
  it('prices from the active bin even when vault ratios differ', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n),
      vaultEntry(QUOTE_VAULT, QUOTE_MINT, 10_000_000_000n),
      mintEntry(BASE_MINT, 6),
      mintEntry(QUOTE_MINT, 9),
    ]);
    const decoded = await meteoraDlmmAdapter.decode(
      { pool: POOL, owner: METEORA_DLMM_PROGRAM_ID, data: poolData(0, 25), slot: 7n },
      contextFor(accounts),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.state.reserves.baseAmount).toBe(1_000_000n);
    expect(decoded.value.priceQuotePerBase).toBeCloseTo(0.001);

    const expected = dlmmPriceYPerX(-760, 25) * 10 ** (9 - 6);
    const live = await meteoraDlmmAdapter.decode(
      {
        pool: POOL,
        owner: METEORA_DLMM_PROGRAM_ID,
        data: encodeMeteoraDlmmAccount({
          tokenXMint: QUOTE_MINT,
          tokenYMint: BASE_MINT,
          reserveX: QUOTE_VAULT,
          reserveY: BASE_VAULT,
          activeId: -760,
          binStep: 25,
        }),
        slot: 7n,
      },
      contextFor(
        memoryAccounts([
          vaultEntry(QUOTE_VAULT, QUOTE_MINT, 5_000_000_000n),
          vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n),
          mintEntry(QUOTE_MINT, 9),
          mintEntry(BASE_MINT, 6),
        ]),
        { baseMint: QUOTE_MINT, quoteMint: BASE_MINT },
      ),
    );
    expect(live.ok).toBe(true);
    if (!live.ok) return;
    const relative = Math.abs((live.value.priceQuotePerBase ?? 0) - expected) / expected;
    expect(relative).toBeLessThan(DLMM_PRICE_RELATIVE_TOLERANCE);
  });

  it('handles swapped orientation and Token-2022 mints', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 2_000_000n, TOKEN_2022_PROGRAM_ID),
      vaultEntry(QUOTE_VAULT, QUOTE_MINT, 2_000_000_000n),
      mintEntry(BASE_MINT, 6, TOKEN_2022_PROGRAM_ID, 8),
      mintEntry(QUOTE_MINT, 9),
    ]);
    const swapped = await meteoraDlmmAdapter.decode(
      { pool: POOL, owner: METEORA_DLMM_PROGRAM_ID, data: poolData(0, 10), slot: 7n },
      contextFor(accounts, { baseMint: QUOTE_MINT, quoteMint: BASE_MINT }),
    );
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) return;
    expect(swapped.value.priceQuotePerBase).toBeCloseTo(1000);
  });

  it('returns typed errors for wrong owner, discriminator, and truncated data', async () => {
    const accounts = memoryAccounts([]);
    expect(
      await meteoraDlmmAdapter.decode(
        { pool: POOL, owner: BASE_MINT, data: poolData(), slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'unknownOwner' } });

    const bad = poolData();
    bad[0] = 9;
    expect(
      await meteoraDlmmAdapter.decode(
        { pool: POOL, owner: METEORA_DLMM_PROGRAM_ID, data: bad, slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'wrongDiscriminator' } });

    expect(
      await meteoraDlmmAdapter.decode(
        { pool: POOL, owner: METEORA_DLMM_PROGRAM_ID, data: poolData().subarray(0, 16), slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'truncatedData' } });
  });
});
