// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import {
  encodeMeteoraDammV2Account,
  METEORA_DAMM_V2_PROGRAM_ID,
  meteoraDammV2Adapter,
} from './meteoraDammV2.js';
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

const Q64 = 1n << 64n;

function poolData(sqrtPrice = 2n * Q64) {
  return encodeMeteoraDammV2Account({
    tokenAMint: BASE_MINT,
    tokenBMint: QUOTE_MINT,
    tokenAVault: BASE_VAULT,
    tokenBVault: QUOTE_VAULT,
    sqrtPrice,
  });
}

describe('meteora DAMM v2 adapter', () => {
  it('prices from sqrt_price even when vault ratios differ', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n),
      vaultEntry(QUOTE_VAULT, QUOTE_MINT, 10_000_000_000n),
      mintEntry(BASE_MINT, 6),
      mintEntry(QUOTE_MINT, 9),
    ]);
    const decoded = await meteoraDammV2Adapter.decode(
      { pool: POOL, owner: METEORA_DAMM_V2_PROGRAM_ID, data: poolData(), slot: 6n },
      contextFor(accounts),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.state.reserves.quoteAmount).toBe(10_000_000_000n);
    expect(decoded.value.priceQuotePerBase).toBeCloseTo(0.004);
  });

  it('handles swapped orientation, mixed decimals, and Token-2022 mints', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 2_000_000n, TOKEN_2022_PROGRAM_ID),
      vaultEntry(QUOTE_VAULT, QUOTE_MINT, 2_000_000_000n),
      mintEntry(BASE_MINT, 6, TOKEN_2022_PROGRAM_ID, 8),
      mintEntry(QUOTE_MINT, 9),
    ]);
    const swapped = await meteoraDammV2Adapter.decode(
      { pool: POOL, owner: METEORA_DAMM_V2_PROGRAM_ID, data: poolData(), slot: 6n },
      contextFor(accounts, { baseMint: QUOTE_MINT }),
    );
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) return;
    expect(swapped.value.priceQuotePerBase).toBeCloseTo(250);
  });

  it('returns typed errors for wrong owner, discriminator, and truncated data', async () => {
    const accounts = memoryAccounts([]);
    expect(
      await meteoraDammV2Adapter.decode(
        { pool: POOL, owner: BASE_MINT, data: poolData(), slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'unknownOwner' } });

    const bad = poolData();
    bad[1] = 0;
    expect(
      await meteoraDammV2Adapter.decode(
        { pool: POOL, owner: METEORA_DAMM_V2_PROGRAM_ID, data: bad, slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'wrongDiscriminator' } });

    expect(
      await meteoraDammV2Adapter.decode(
        {
          pool: POOL,
          owner: METEORA_DAMM_V2_PROGRAM_ID,
          data: poolData().subarray(0, 24),
          slot: 1n,
        },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'truncatedData' } });
  });
});
