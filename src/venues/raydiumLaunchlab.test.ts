// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import {
  encodeRaydiumLaunchlabAccount,
  encodeRaydiumLaunchlabGlobalConfig,
  LAUNCHLAB_STATUS_MIGRATE,
  LAUNCHLAB_STATUS_TRADE,
  RAYDIUM_LAUNCHLAB_PROGRAM_ID,
  raydiumLaunchlabAdapter,
} from './raydiumLaunchlab.js';
import {
  BASE_MINT,
  BASE_VAULT,
  contextFor,
  GLOBAL_CONFIG,
  memoryAccounts,
  mintEntry,
  POOL,
  QUOTE_MINT,
  QUOTE_VAULT,
  TOKEN_2022_PROGRAM_ID,
  USDC,
  vaultEntry,
} from './testkit.js';

function poolData(
  overrides: {
    status?: number;
    quoteMint?: typeof QUOTE_MINT | typeof USDC;
    realBase?: bigint;
    realQuote?: bigint;
  } = {},
) {
  return encodeRaydiumLaunchlabAccount({
    ...(overrides.status !== undefined ? { status: overrides.status } : {}),
    virtualBase: 1_000_000_000n,
    virtualQuote: 2_000_000_000n,
    realBase: overrides.realBase ?? 0n,
    realQuote: overrides.realQuote ?? 0n,
    globalConfig: GLOBAL_CONFIG,
    baseMint: BASE_MINT,
    quoteMint: overrides.quoteMint ?? QUOTE_MINT,
    baseVault: BASE_VAULT,
    quoteVault: QUOTE_VAULT,
  });
}

function fundedAccounts(quoteMint = QUOTE_MINT, quoteDecimals = 9, curveType = 0) {
  return memoryAccounts([
    vaultEntry(BASE_VAULT, BASE_MINT, 9_000_000_000n),
    vaultEntry(QUOTE_VAULT, quoteMint, 50_000_000n),
    mintEntry(BASE_MINT, 6),
    mintEntry(quoteMint, quoteDecimals),
    {
      address: GLOBAL_CONFIG,
      owner: RAYDIUM_LAUNCHLAB_PROGRAM_ID,
      data: encodeRaydiumLaunchlabGlobalConfig(curveType),
    },
  ]);
}

describe('raydium LaunchLab adapter', () => {
  it('prices the constant-product curve from virtual and real reserves', async () => {
    const decoded = await raydiumLaunchlabAdapter.decode(
      {
        pool: POOL,
        owner: RAYDIUM_LAUNCHLAB_PROGRAM_ID,
        data: poolData({ realBase: 0n, realQuote: 0n }),
        slot: 8n,
      },
      contextFor(fundedAccounts()),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.complete).toBe(false);
    expect(decoded.value.state.quoteMint).toBe(QUOTE_MINT);
    expect(decoded.value.state.reserves.baseAmount).toBe(9_000_000_000n);
    expect(decoded.value.priceQuotePerBase).toBeCloseTo(0.002);
  });

  it('uses a non-SOL quote mint, swapped orientation, and Token-2022', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n, TOKEN_2022_PROGRAM_ID),
      vaultEntry(QUOTE_VAULT, USDC, 3_000_000n),
      mintEntry(BASE_MINT, 6, TOKEN_2022_PROGRAM_ID, 8),
      mintEntry(USDC, 6),
      {
        address: GLOBAL_CONFIG,
        owner: RAYDIUM_LAUNCHLAB_PROGRAM_ID,
        data: encodeRaydiumLaunchlabGlobalConfig(0),
      },
    ]);
    const decoded = await raydiumLaunchlabAdapter.decode(
      {
        pool: POOL,
        owner: RAYDIUM_LAUNCHLAB_PROGRAM_ID,
        data: poolData({ quoteMint: USDC }),
        slot: 8n,
      },
      contextFor(accounts, { baseMint: USDC, quoteMint: BASE_MINT }),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.state.quoteMint).toBe(BASE_MINT);
    expect(decoded.value.priceQuotePerBase).toBeCloseTo(0.5);
  });

  it('marks migrate and trade status complete so later code can stop pricing', async () => {
    for (const status of [LAUNCHLAB_STATUS_MIGRATE, LAUNCHLAB_STATUS_TRADE]) {
      const decoded = await raydiumLaunchlabAdapter.decode(
        { pool: POOL, owner: RAYDIUM_LAUNCHLAB_PROGRAM_ID, data: poolData({ status }), slot: 8n },
        contextFor(fundedAccounts()),
      );
      expect(decoded.ok).toBe(true);
      if (!decoded.ok) return;
      expect(decoded.value.complete).toBe(true);
      expect(decoded.value.priceQuotePerBase).toBeNull();
    }
  });

  it('returns typed errors for wrong owner, discriminator, and truncated data', async () => {
    const accounts = memoryAccounts([]);
    expect(
      await raydiumLaunchlabAdapter.decode(
        { pool: POOL, owner: BASE_MINT, data: poolData(), slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'unknownOwner' } });

    const bad = poolData();
    bad[2] = 0;
    expect(
      await raydiumLaunchlabAdapter.decode(
        { pool: POOL, owner: RAYDIUM_LAUNCHLAB_PROGRAM_ID, data: bad, slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'wrongDiscriminator' } });

    expect(
      await raydiumLaunchlabAdapter.decode(
        {
          pool: POOL,
          owner: RAYDIUM_LAUNCHLAB_PROGRAM_ID,
          data: poolData().subarray(0, 18),
          slot: 1n,
        },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'truncatedData' } });
  });
});
