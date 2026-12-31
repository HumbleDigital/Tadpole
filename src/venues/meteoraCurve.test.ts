// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import {
  encodeMeteoraCurveAccount,
  encodeMeteoraCurveConfig,
  METEORA_CURVE_PROGRAM_ID,
  meteoraCurveAdapter,
} from './meteoraCurve.js';
import {
  BASE_MINT,
  BASE_VAULT,
  CONFIG,
  contextFor,
  memoryAccounts,
  mintEntry,
  POOL,
  QUOTE_MINT,
  QUOTE_VAULT,
  TOKEN_2022_PROGRAM_ID,
  USDC,
  vaultEntry,
} from './testkit.js';

const Q64 = 1n << 64n;

function poolData(
  overrides: Partial<{ sqrtPrice: bigint; isMigrated: number; migrationProgress: number }> = {},
) {
  return encodeMeteoraCurveAccount({
    config: CONFIG,
    baseMint: BASE_MINT,
    baseVault: BASE_VAULT,
    quoteVault: QUOTE_VAULT,
    sqrtPrice: overrides.sqrtPrice ?? 2n * Q64,
    ...(overrides.isMigrated !== undefined ? { isMigrated: overrides.isMigrated } : {}),
    ...(overrides.migrationProgress !== undefined
      ? { migrationProgress: overrides.migrationProgress }
      : {}),
  });
}

function curveAccounts(quoteMint = QUOTE_MINT, quoteDecimals = 9) {
  return memoryAccounts([
    vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n),
    vaultEntry(QUOTE_VAULT, quoteMint, 8_000_000_000n),
    mintEntry(BASE_MINT, 6),
    mintEntry(quoteMint, quoteDecimals),
    {
      address: CONFIG,
      owner: METEORA_CURVE_PROGRAM_ID,
      data: encodeMeteoraCurveConfig(quoteMint),
    },
  ]);
}

describe('meteora dynamic bonding curve adapter', () => {
  it('prices from sqrt_price and reports vault liquidity', async () => {
    const decoded = await meteoraCurveAdapter.decode(
      { pool: POOL, owner: METEORA_CURVE_PROGRAM_ID, data: poolData(), slot: 9n },
      contextFor(curveAccounts()),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.complete).toBe(false);
    expect(decoded.value.state.reserves.quoteAmount).toBe(8_000_000_000n);
    expect(decoded.value.priceQuotePerBase).toBeCloseTo(0.004);
  });

  it('uses the config quote mint, swapped orientation, and Token-2022', async () => {
    const accounts = memoryAccounts([
      vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n, TOKEN_2022_PROGRAM_ID),
      vaultEntry(QUOTE_VAULT, USDC, 4_000_000n),
      mintEntry(BASE_MINT, 6, TOKEN_2022_PROGRAM_ID, 8),
      mintEntry(USDC, 6),
      {
        address: CONFIG,
        owner: METEORA_CURVE_PROGRAM_ID,
        data: encodeMeteoraCurveConfig(USDC),
      },
    ]);
    const decoded = await meteoraCurveAdapter.decode(
      { pool: POOL, owner: METEORA_CURVE_PROGRAM_ID, data: poolData(), slot: 9n },
      contextFor(accounts, { baseMint: USDC, quoteMint: BASE_MINT }),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.state.baseMint).toBe(USDC);
    expect(decoded.value.priceQuotePerBase).toBeCloseTo(0.25);
  });

  it('marks migrated curves complete so later code can stop pricing', async () => {
    const decoded = await meteoraCurveAdapter.decode(
      {
        pool: POOL,
        owner: METEORA_CURVE_PROGRAM_ID,
        data: poolData({ isMigrated: 1, migrationProgress: 3 }),
        slot: 9n,
      },
      contextFor(curveAccounts()),
    );
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.complete).toBe(true);
    expect(decoded.value.priceQuotePerBase).toBeNull();
  });

  it('returns typed errors for wrong owner, discriminator, and truncated data', async () => {
    const accounts = memoryAccounts([]);
    expect(
      await meteoraCurveAdapter.decode(
        { pool: POOL, owner: BASE_MINT, data: poolData(), slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'unknownOwner' } });

    const bad = poolData();
    bad[0] = 1;
    expect(
      await meteoraCurveAdapter.decode(
        { pool: POOL, owner: METEORA_CURVE_PROGRAM_ID, data: bad, slot: 1n },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'wrongDiscriminator' } });

    expect(
      await meteoraCurveAdapter.decode(
        {
          pool: POOL,
          owner: METEORA_CURVE_PROGRAM_ID,
          data: poolData().subarray(0, 12),
          slot: 1n,
        },
        contextFor(accounts),
      ),
    ).toMatchObject({ ok: false, error: { code: 'truncatedData' } });
  });
});
