// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { encodePumpfunAccount, PUMPFUN_PROGRAM_ID } from './pumpfun.js';
import { encodeRaydiumCpmmAccount, RAYDIUM_CPMM_PROGRAM_ID } from './raydiumCpmm.js';
import { migrationDestination, relatedPoolAccounts } from './related.js';
import { BASE_MINT, BASE_VAULT, QUOTE_MINT, QUOTE_VAULT } from './testkit.js';

describe('relatedPoolAccounts', () => {
  it('lists CPMM vaults and no extra pump.fun accounts', () => {
    const cpmm = relatedPoolAccounts(
      RAYDIUM_CPMM_PROGRAM_ID,
      encodeRaydiumCpmmAccount({
        token0Vault: BASE_VAULT,
        token1Vault: QUOTE_VAULT,
        token0Mint: BASE_MINT,
        token1Mint: QUOTE_MINT,
      }),
    );
    expect(cpmm.accounts).toEqual([BASE_VAULT, QUOTE_VAULT]);
    const pump = relatedPoolAccounts(
      PUMPFUN_PROGRAM_ID,
      encodePumpfunAccount({
        virtualTokenReserves: 1n,
        virtualQuoteReserves: 1n,
      }),
    );
    expect(pump.accounts).toEqual([]);
    expect(migrationDestination('pumpfun')).toBe('pump-amm');
  });
});
