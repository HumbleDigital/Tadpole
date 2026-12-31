// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { address, type Address } from '@solana/kit';
import type { AccountInfoResult } from '../rpc/client.js';
import { createMintDecimalsCache } from './mintCache.js';
import {
  encodeMintAccount,
  encodeTokenAccount,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from './spl.js';
import type { AccountReader, DecodeContext } from './types.js';

export const POOL = address('58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2');
export const BASE_MINT = address('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263');
export const QUOTE_MINT = address('So11111111111111111111111111111111111111112');
export const USDC = address('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
export const BASE_VAULT = address('5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1');
export const QUOTE_VAULT = address('HRk9CMrpq7Jn9sh7mzxE8CChHG8dneX9p475QKz4Fsfc');
export const OTHER_PROGRAM = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const CONFIG = address('4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi');
export const GLOBAL_CONFIG = address('6s1xP3hpbAfFoNtUNF8mfHsjr2Bd97JxFJRWLbL6aHuX');

export function memoryAccounts(
  entries: ReadonlyArray<{
    address: Address;
    owner: Address;
    data: Uint8Array;
    slot?: bigint;
  }>,
): AccountReader {
  const map = new Map(entries.map((entry) => [entry.address, entry]));
  return {
    async getAccountInfo(account) {
      const found = map.get(account);
      if (!found) return null;
      const result: AccountInfoResult = {
        slot: found.slot ?? 1n,
        lamports: 1n,
        owner: found.owner,
        executable: false,
        data: found.data,
      };
      return result;
    },
  };
}

export function mintEntry(
  mint: Address,
  decimals: number,
  owner: Address = TOKEN_PROGRAM_ID,
  extraBytes = 0,
): { address: Address; owner: Address; data: Uint8Array } {
  const base = encodeMintAccount(decimals);
  const data = extraBytes > 0 ? concat(base, new Uint8Array(extraBytes)) : base;
  return { address: mint, owner, data };
}

export function vaultEntry(
  vault: Address,
  mint: Address,
  amount: bigint,
  owner: Address = TOKEN_PROGRAM_ID,
): { address: Address; owner: Address; data: Uint8Array } {
  return {
    address: vault,
    owner,
    data: encodeTokenAccount({ mint, owner: POOL, amount }),
  };
}

export function contextFor(
  accounts: AccountReader,
  orientation?: DecodeContext['orientation'],
): DecodeContext {
  return {
    accounts,
    mints: createMintDecimalsCache(accounts),
    ...(orientation ? { orientation } : {}),
  };
}

export function concat(left: Uint8Array, right: Uint8Array): Uint8Array {
  const out = new Uint8Array(left.length + right.length);
  out.set(left, 0);
  out.set(right, left.length);
  return out;
}

export { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID };
