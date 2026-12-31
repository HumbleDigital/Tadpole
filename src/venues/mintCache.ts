// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import { VenueError } from './errors.js';
import { decodeMintDecimals, isTokenProgram } from './spl.js';
import type { AccountReader, MintDecimalsReader } from './types.js';

export function createMintDecimalsCache(accounts: AccountReader): MintDecimalsReader {
  const cache = new Map<Address, number>();

  return {
    async getDecimals(mint: Address): Promise<number> {
      const cached = cache.get(mint);
      if (cached !== undefined) {
        return cached;
      }
      const account = await accounts.getAccountInfo(mint);
      if (!account) {
        throw new VenueError('unknownDecimals', `Mint account ${mint} was not found`);
      }
      if (!isTokenProgram(account.owner)) {
        throw new VenueError(
          'unknownDecimals',
          `Mint account ${mint} is not owned by SPL Token or Token-2022`,
        );
      }
      const decimals = decodeMintDecimals(account.data, mint);
      cache.set(mint, decimals);
      return decimals;
    },
  };
}
