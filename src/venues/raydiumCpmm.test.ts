// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import {
  encodeRaydiumCpmmAccount,
  RAYDIUM_CPMM_PROGRAM_ID,
  raydiumCpmmAdapter,
} from './raydiumCpmm.js';
import {
  BASE_MINT,
  BASE_VAULT,
  contextFor,
  memoryAccounts,
  mintEntry,
  POOL,
  QUOTE_MINT,
  QUOTE_VAULT,
  vaultEntry,
} from './testkit.js';

function poolData(fees = 0n) {
  return encodeRaydiumCpmmAccount({
    token0Vault: BASE_VAULT,
    token1Vault: QUOTE_VAULT,
    token0Mint: BASE_MINT,
    token1Mint: QUOTE_MINT,
    protocolFeesToken0: fees,
  });
}

describe('raydium CPMM adapter', () => {
  it('subtracts accrued fees and prices both orientations', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 2_000_100n),
      vaultEntry(QUOTE_VAULT, QUOTE_MINT, 4_000_000_000n),
      mintEntry(BASE_MINT, 6),
      mintEntry(QUOTE_MINT, 9),
    ]);
    const decoded = await raydiumCpmmAdapter.decode(
      { pool: POOL, owner: RAYDIUM_CPMM_PROGRAM_ID, data: poolData(100n), slot: 3n },
      contextFor(accounts),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.state.reserves.baseAmount).toBe(2_000_000n);
    expect(decoded.value.priceQuotePerBase).toBe(2);

    const swapped = await raydiumCpmmAdapter.decode(
      { pool: POOL, owner: RAYDIUM_CPMM_PROGRAM_ID, data: poolData(100n), slot: 3n },
      contextFor(accounts, { baseMint: QUOTE_MINT }),
    );
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) return;
    expect(swapped.value.state.baseMint).toBe(QUOTE_MINT);
    expect(swapped.value.priceQuotePerBase).toBe(0.5);
  });

  it('returns typed errors for wrong owner, discriminator, and truncated data', async () => {
    const accounts = memoryAccounts([]);
    const wrongOwner = await raydiumCpmmAdapter.decode(
      { pool: POOL, owner: BASE_MINT, data: poolData(), slot: 1n },
      contextFor(accounts),
    );
    expect(wrongOwner).toMatchObject({ ok: false, error: { code: 'unknownOwner' } });

    const badDisc = poolData();
    badDisc[0] = 0;
    const wrongDisc = await raydiumCpmmAdapter.decode(
      { pool: POOL, owner: RAYDIUM_CPMM_PROGRAM_ID, data: badDisc, slot: 1n },
      contextFor(accounts),
    );
    expect(wrongDisc).toMatchObject({ ok: false, error: { code: 'wrongDiscriminator' } });

    const truncated = await raydiumCpmmAdapter.decode(
      { pool: POOL, owner: RAYDIUM_CPMM_PROGRAM_ID, data: poolData().subarray(0, 20), slot: 1n },
      contextFor(accounts),
    );
    expect(truncated).toMatchObject({ ok: false, error: { code: 'truncatedData' } });
  });
});
