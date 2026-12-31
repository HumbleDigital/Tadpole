// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { VenueError } from './errors.js';
import { createMintDecimalsCache } from './mintCache.js';
import { encodeMintAccount } from './spl.js';
import {
  BASE_MINT,
  memoryAccounts,
  mintEntry,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from './testkit.js';

describe('createMintDecimalsCache', () => {
  it('reads SPL Token mint decimals and caches the result', async () => {
    let reads = 0;
    const inner = memoryAccounts([mintEntry(BASE_MINT, 6)]);
    const cache = createMintDecimalsCache({
      async getAccountInfo(account) {
        reads += 1;
        return inner.getAccountInfo(account);
      },
    });
    expect(await cache.getDecimals(BASE_MINT)).toBe(6);
    expect(await cache.getDecimals(BASE_MINT)).toBe(6);
    expect(reads).toBe(1);
  });

  it('reads Token-2022 mint decimals from the shared mint prefix', async () => {
    const cache = createMintDecimalsCache(
      memoryAccounts([mintEntry(BASE_MINT, 9, TOKEN_2022_PROGRAM_ID, 16)]),
    );
    expect(await cache.getDecimals(BASE_MINT)).toBe(9);
  });

  it('fails when the mint is missing, truncated, or not a token mint', async () => {
    const missing = createMintDecimalsCache(memoryAccounts([]));
    await expect(missing.getDecimals(BASE_MINT)).rejects.toBeInstanceOf(VenueError);

    const truncated = createMintDecimalsCache(
      memoryAccounts([{ address: BASE_MINT, owner: TOKEN_PROGRAM_ID, data: new Uint8Array(10) }]),
    );
    await expect(truncated.getDecimals(BASE_MINT)).rejects.toMatchObject({ code: 'truncatedData' });

    const wrongOwner = createMintDecimalsCache(
      memoryAccounts([{ address: BASE_MINT, owner: BASE_MINT, data: encodeMintAccount(6) }]),
    );
    await expect(wrongOwner.getDecimals(BASE_MINT)).rejects.toMatchObject({
      code: 'unknownDecimals',
    });
  });
});
