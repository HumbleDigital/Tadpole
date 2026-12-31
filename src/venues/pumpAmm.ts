// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Layout source: https://github.com/pump-fun/pump-public-docs/blob/main/docs/PUMP_SWAP_README.md
// Effective quote reserves = quote vault amount + virtual_quote_reserves (i128).
// See also https://github.com/pump-fun/pump-public-docs/blob/main/docs/NEGATIVE_VIRTUAL_QUOTE_RESERVES.md

import {
  address,
  fixDecoderSize,
  fixEncoderSize,
  getBytesDecoder,
  getBytesEncoder,
  getI128Decoder,
  getI128Encoder,
  getStructDecoder,
  getStructEncoder,
  type Address,
} from '@solana/kit';
import {
  addressDecoder,
  addressEncoder,
  boolDecoder,
  boolEncoder,
  bytesEqual,
  readDiscriminator,
  u16Decoder,
  u16Encoder,
  u64Decoder,
  u64Encoder,
  u8Decoder,
  u8Encoder,
} from './codecs.js';
import { err, VenueError, type VenueResult } from './errors.js';
import { assemblePool, catchDecode } from './assemble.js';
import { readVaultAmount } from './vaults.js';
import type { DecodeContext, PoolAccountInput, PoolDecode, VenueAdapter } from './types.js';

export const PUMP_AMM_PROGRAM_ID = address('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA');
export const PUMP_AMM_POOL_DISCRIMINATOR = Uint8Array.from([241, 154, 109, 4, 17, 177, 109, 188]);

const poolPrefixDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['poolBump', u8Decoder],
  ['index', u16Decoder],
  ['creator', addressDecoder],
  ['baseMint', addressDecoder],
  ['quoteMint', addressDecoder],
  ['lpMint', addressDecoder],
  ['poolBaseTokenAccount', addressDecoder],
  ['poolQuoteTokenAccount', addressDecoder],
  ['lpSupply', u64Decoder],
  ['coinCreator', addressDecoder],
  ['isMayhemMode', boolDecoder],
]);

const poolPrefixEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['poolBump', u8Encoder],
  ['index', u16Encoder],
  ['creator', addressEncoder],
  ['baseMint', addressEncoder],
  ['quoteMint', addressEncoder],
  ['lpMint', addressEncoder],
  ['poolBaseTokenAccount', addressEncoder],
  ['poolQuoteTokenAccount', addressEncoder],
  ['lpSupply', u64Encoder],
  ['coinCreator', addressEncoder],
  ['isMayhemMode', boolEncoder],
]);

export type PumpAmmAccount = {
  readonly baseMint: Address;
  readonly quoteMint: Address;
  readonly poolBaseTokenAccount: Address;
  readonly poolQuoteTokenAccount: Address;
  readonly virtualQuoteReserves: bigint;
};

export function decodePumpAmmAccount(data: Uint8Array): PumpAmmAccount {
  const discriminator = readDiscriminator(data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'Pump AMM account is truncated');
  }
  if (!bytesEqual(discriminator, PUMP_AMM_POOL_DISCRIMINATOR)) {
    throw new VenueError('wrongDiscriminator', 'Pump AMM discriminator does not match Pool');
  }
  if (data.length < poolPrefixDecoder.fixedSize) {
    throw new VenueError('truncatedData', 'Pump AMM account is truncated');
  }
  const decoded = poolPrefixDecoder.decode(data.subarray(0, poolPrefixDecoder.fixedSize));
  let offset = poolPrefixDecoder.fixedSize;
  if (data.length >= offset + 1) {
    offset += 1; // is_cashback_coin
  }
  let virtualQuoteReserves = 0n;
  if (data.length >= offset + 16) {
    virtualQuoteReserves = getI128Decoder().decode(data, offset);
  }
  return {
    baseMint: decoded.baseMint,
    quoteMint: decoded.quoteMint,
    poolBaseTokenAccount: decoded.poolBaseTokenAccount,
    poolQuoteTokenAccount: decoded.poolQuoteTokenAccount,
    virtualQuoteReserves,
  };
}

export function encodePumpAmmAccount(input: {
  readonly baseMint: Address;
  readonly quoteMint: Address;
  readonly poolBaseTokenAccount: Address;
  readonly poolQuoteTokenAccount: Address;
  readonly virtualQuoteReserves?: bigint;
  readonly includeVirtualQuoteReserves?: boolean;
}): Uint8Array {
  const dummy = address('11111111111111111111111111111111');
  const prefix = poolPrefixEncoder.encode({
    discriminator: PUMP_AMM_POOL_DISCRIMINATOR,
    poolBump: 255,
    index: 0,
    creator: dummy,
    baseMint: input.baseMint,
    quoteMint: input.quoteMint,
    lpMint: dummy,
    poolBaseTokenAccount: input.poolBaseTokenAccount,
    poolQuoteTokenAccount: input.poolQuoteTokenAccount,
    lpSupply: 0n,
    coinCreator: dummy,
    isMayhemMode: false,
  });
  const prefixBytes = prefix instanceof Uint8Array ? prefix : Uint8Array.from(prefix);
  if (input.includeVirtualQuoteReserves === false) {
    return prefixBytes;
  }
  const extra = new Uint8Array(1 + 16);
  extra[0] = 0;
  extra.set(getI128Encoder().encode(input.virtualQuoteReserves ?? 0n), 1);
  const data = new Uint8Array(prefixBytes.length + extra.length);
  data.set(prefixBytes, 0);
  data.set(extra, prefixBytes.length);
  return data;
}

function effectiveQuoteReserves(
  vaultAmount: bigint,
  virtualQuoteReserves: bigint,
  pool: Address,
): bigint {
  const effective = vaultAmount + virtualQuoteReserves;
  if (effective < 0n) {
    throw new VenueError('decodeFailed', 'Pump AMM effective quote reserves are negative', {
      venue: 'pump-amm',
      pool,
    });
  }
  return effective;
}

async function decode(
  input: PoolAccountInput,
  context: DecodeContext,
): Promise<VenueResult<PoolDecode>> {
  if (input.owner !== PUMP_AMM_PROGRAM_ID) {
    return err(
      new VenueError('unknownOwner', 'Account owner is not Pump AMM', {
        venue: 'pump-amm',
        pool: input.pool,
      }),
    );
  }
  const decoded = catchDecode('pump-amm', input.pool, () => decodePumpAmmAccount(input.data));
  if (!decoded.ok) return decoded;
  try {
    const [baseAmount, quoteVault] = await Promise.all([
      readVaultAmount(context.accounts, decoded.value.poolBaseTokenAccount, decoded.value.baseMint),
      readVaultAmount(
        context.accounts,
        decoded.value.poolQuoteTokenAccount,
        decoded.value.quoteMint,
      ),
    ]);
    return assemblePool({
      venue: 'pump-amm',
      pool: input.pool,
      slot: input.slot,
      mintA: decoded.value.baseMint,
      mintB: decoded.value.quoteMint,
      amountA: baseAmount,
      amountB: effectiveQuoteReserves(quoteVault, decoded.value.virtualQuoteReserves, input.pool),
      complete: false,
      context,
    });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, { venue: 'pump-amm', pool: input.pool }),
      );
    }
    const message = error instanceof Error ? error.message : 'Pump AMM decode failed';
    return err(new VenueError('decodeFailed', message, { venue: 'pump-amm', pool: input.pool }));
  }
}

export const pumpAmmAdapter: VenueAdapter = {
  venue: 'pump-amm',
  programId: PUMP_AMM_PROGRAM_ID,
  decode,
};
