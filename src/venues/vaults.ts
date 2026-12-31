// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import { VenueError } from './errors.js';
import { decodeTokenAccountAmount, isTokenProgram } from './spl.js';
import type { AccountReader } from './types.js';

export async function readVaultAmount(
  accounts: AccountReader,
  vault: Address,
  expectedMint: Address,
): Promise<bigint> {
  const account = await accounts.getAccountInfo(vault);
  if (!account) {
    throw new VenueError('missingAccount', `Vault account ${vault} was not found`);
  }
  if (!isTokenProgram(account.owner)) {
    throw new VenueError('wrongVaultOwner', `Vault account ${vault} is not a token account`);
  }
  const decoded = decodeTokenAccountAmount(account.data, vault);
  if (decoded.mint !== expectedMint) {
    throw new VenueError('decodeFailed', `Vault ${vault} mint does not match the pool mint`);
  }
  return decoded.amount;
}
