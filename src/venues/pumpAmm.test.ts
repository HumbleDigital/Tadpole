// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { encodePumpAmmAccount, PUMP_AMM_PROGRAM_ID, pumpAmmAdapter } from './pumpAmm.js';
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

describe('pump AMM adapter', () => {
  it('adds signed virtual quote reserves before pricing', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 2_000_000n),
      vaultEntry(QUOTE_VAULT, QUOTE_MINT, 5_000_000_000n),
      mintEntry(BASE_MINT, 6),
      mintEntry(QUOTE_MINT, 9),
    ]);
    const data = encodePumpAmmAccount({
      baseMint: BASE_MINT,
      quoteMint: QUOTE_MINT,
      poolBaseTokenAccount: BASE_VAULT,
      poolQuoteTokenAccount: QUOTE_VAULT,
      virtualQuoteReserves: -1_000_000_000n,
    });
    const decoded = await pumpAmmAdapter.decode(
      { pool: POOL, owner: PUMP_AMM_PROGRAM_ID, data, slot: 4n },
      contextFor(accounts),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.state.reserves.quoteAmount).toBe(4_000_000_000n);
    expect(decoded.value.priceQuotePerBase).toBe(2);
  });

  it('treats a missing virtual_quote_reserves field as zero', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n),
      vaultEntry(QUOTE_VAULT, QUOTE_MINT, 1_000_000_000n),
      mintEntry(BASE_MINT, 6),
      mintEntry(QUOTE_MINT, 9),
    ]);
    const data = encodePumpAmmAccount({
      baseMint: BASE_MINT,
      quoteMint: QUOTE_MINT,
      poolBaseTokenAccount: BASE_VAULT,
      poolQuoteTokenAccount: QUOTE_VAULT,
      includeVirtualQuoteReserves: false,
    });
    const decoded = await pumpAmmAdapter.decode(
      { pool: POOL, owner: PUMP_AMM_PROGRAM_ID, data, slot: 4n },
      contextFor(accounts, { quoteMint: QUOTE_MINT }),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.priceQuotePerBase).toBe(1);
  });

  it('returns typed errors for wrong owner, discriminator, and truncated data', async () => {
    const data = encodePumpAmmAccount({
      baseMint: BASE_MINT,
      quoteMint: QUOTE_MINT,
      poolBaseTokenAccount: BASE_VAULT,
      poolQuoteTokenAccount: QUOTE_VAULT,
    });
    const accounts = memoryAccounts([]);
    expect(
      await pumpAmmAdapter.decode(
        { pool: POOL, owner: BASE_MINT, data, slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'unknownOwner' } });

    const bad = data.slice();
    bad[0] = 1;
    expect(
      await pumpAmmAdapter.decode(
        { pool: POOL, owner: PUMP_AMM_PROGRAM_ID, data: bad, slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'wrongDiscriminator' } });

    expect(
      await pumpAmmAdapter.decode(
        { pool: POOL, owner: PUMP_AMM_PROGRAM_ID, data: data.subarray(0, 12), slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'truncatedData' } });
  });
});
