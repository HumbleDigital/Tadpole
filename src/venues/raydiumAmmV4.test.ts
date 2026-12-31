// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import {
  encodeRaydiumAmmV4Account,
  RAYDIUM_AMM_V4_PROGRAM_ID,
  raydiumAmmV4Adapter,
} from './raydiumAmmV4.js';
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

function poolData() {
  return encodeRaydiumAmmV4Account({
    coinVault: BASE_VAULT,
    pcVault: QUOTE_VAULT,
    coinMint: BASE_MINT,
    pcMint: QUOTE_MINT,
    needTakePnlCoin: 0n,
    needTakePnlPc: 0n,
  });
}

describe('raydium AMM v4 adapter', () => {
  it('prices both orientations and mixed decimals', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 2_000_000n),
      vaultEntry(QUOTE_VAULT, QUOTE_MINT, 4_000_000_000n),
      mintEntry(BASE_MINT, 6),
      mintEntry(QUOTE_MINT, 9),
    ]);
    const decoded = await raydiumAmmV4Adapter.decode(
      { pool: POOL, owner: RAYDIUM_AMM_V4_PROGRAM_ID, data: poolData(), slot: 9n },
      contextFor(accounts),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.state.baseMint).toBe(BASE_MINT);
    expect(decoded.value.state.quoteMint).toBe(QUOTE_MINT);
    expect(decoded.value.priceQuotePerBase).toBe(2);

    const swapped = await raydiumAmmV4Adapter.decode(
      { pool: POOL, owner: RAYDIUM_AMM_V4_PROGRAM_ID, data: poolData(), slot: 9n },
      contextFor(accounts, { baseMint: QUOTE_MINT, quoteMint: BASE_MINT }),
    );
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) return;
    expect(swapped.value.priceQuotePerBase).toBe(0.5);
  });

  it('reads Token-2022 mint decimals', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000_000n, TOKEN_2022_PROGRAM_ID),
      vaultEntry(QUOTE_VAULT, QUOTE_MINT, 1_000_000_000n),
      mintEntry(BASE_MINT, 9, TOKEN_2022_PROGRAM_ID, 8),
      mintEntry(QUOTE_MINT, 9),
    ]);
    const decoded = await raydiumAmmV4Adapter.decode(
      { pool: POOL, owner: RAYDIUM_AMM_V4_PROGRAM_ID, data: poolData(), slot: 1n },
      contextFor(accounts),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.priceQuotePerBase).toBe(1);
  });

  it('returns typed errors for wrong owner, truncated data, and missing vaults', async () => {
    const accounts = memoryAccounts([]);
    const wrongOwner = await raydiumAmmV4Adapter.decode(
      { pool: POOL, owner: BASE_MINT, data: poolData(), slot: 1n },
      contextFor(accounts),
    );
    expect(wrongOwner).toMatchObject({ ok: false, error: { code: 'unknownOwner' } });

    const truncated = await raydiumAmmV4Adapter.decode(
      { pool: POOL, owner: RAYDIUM_AMM_V4_PROGRAM_ID, data: new Uint8Array(10), slot: 1n },
      contextFor(accounts),
    );
    expect(truncated).toMatchObject({ ok: false, error: { code: 'truncatedData' } });

    const missingVault = await raydiumAmmV4Adapter.decode(
      { pool: POOL, owner: RAYDIUM_AMM_V4_PROGRAM_ID, data: poolData(), slot: 1n },
      contextFor(accounts),
    );
    expect(missingVault).toMatchObject({ ok: false, error: { code: 'missingAccount' } });
  });
});
