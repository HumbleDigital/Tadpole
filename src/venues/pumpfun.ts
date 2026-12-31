// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Layout source: https://github.com/pump-fun/pump-public-docs/blob/main/docs/PUMP_PROGRAM_README.md
// Price uses virtual token and virtual quote reserves. complete=true means later
// code should emit migrated and stop pricing. The bonding-curve account does not
// store the base mint; callers supply it through orientation.baseMint.

import {
  address,
  fixDecoderSize,
  fixEncoderSize,
  getBytesDecoder,
  getBytesEncoder,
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
  u64Decoder,
  u64Encoder,
} from './codecs.js';
import { err, VenueError, type VenueResult } from './errors.js';
import { assemblePool, catchDecode } from './assemble.js';
import { WRAPPED_SOL_MINT } from './orientation.js';
import type { DecodeContext, PoolAccountInput, PoolDecode, VenueAdapter } from './types.js';

export const PUMPFUN_PROGRAM_ID = address('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');
export const PUMPFUN_BONDING_CURVE_DISCRIMINATOR = Uint8Array.from([
  23, 183, 248, 55, 96, 216, 172, 96,
]);
export const SYSTEM_PROGRAM_ID = address('11111111111111111111111111111111');

const curvePrefixDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['virtualTokenReserves', u64Decoder],
  ['virtualQuoteReserves', u64Decoder],
  ['realTokenReserves', u64Decoder],
  ['realQuoteReserves', u64Decoder],
  ['tokenTotalSupply', u64Decoder],
  ['complete', boolDecoder],
]);

const curvePrefixEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['virtualTokenReserves', u64Encoder],
  ['virtualQuoteReserves', u64Encoder],
  ['realTokenReserves', u64Encoder],
  ['realQuoteReserves', u64Encoder],
  ['tokenTotalSupply', u64Encoder],
  ['complete', boolEncoder],
]);

export type PumpfunAccount = {
  readonly virtualTokenReserves: bigint;
  readonly virtualQuoteReserves: bigint;
  readonly complete: boolean;
  readonly quoteMint: Address;
};

export function decodePumpfunAccount(data: Uint8Array): PumpfunAccount {
  const discriminator = readDiscriminator(data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'Pump.fun bonding curve account is truncated');
  }
  if (!bytesEqual(discriminator, PUMPFUN_BONDING_CURVE_DISCRIMINATOR)) {
    throw new VenueError(
      'wrongDiscriminator',
      'Pump.fun discriminator does not match BondingCurve',
    );
  }
  if (data.length < curvePrefixDecoder.fixedSize) {
    throw new VenueError('truncatedData', 'Pump.fun bonding curve account is truncated');
  }
  const decoded = curvePrefixDecoder.decode(data.subarray(0, curvePrefixDecoder.fixedSize));
  let offset = curvePrefixDecoder.fixedSize;
  // creator pubkey, is_mayhem_mode, is_cashback_coin
  if (data.length >= offset + 32) {
    offset += 32;
  }
  if (data.length >= offset + 1) {
    offset += 1;
  }
  if (data.length >= offset + 1) {
    offset += 1;
  }
  let quoteMint: Address = WRAPPED_SOL_MINT;
  if (data.length >= offset + 32) {
    const stored = addressDecoder.decode(data, offset);
    if (stored !== SYSTEM_PROGRAM_ID) {
      quoteMint = stored;
    }
  }
  return {
    virtualTokenReserves: decoded.virtualTokenReserves,
    virtualQuoteReserves: decoded.virtualQuoteReserves,
    complete: decoded.complete,
    quoteMint,
  };
}

export function encodePumpfunAccount(input: {
  readonly virtualTokenReserves: bigint;
  readonly virtualQuoteReserves: bigint;
  readonly complete?: boolean;
  readonly quoteMint?: Address;
}): Uint8Array {
  const prefix = curvePrefixEncoder.encode({
    discriminator: PUMPFUN_BONDING_CURVE_DISCRIMINATOR,
    virtualTokenReserves: input.virtualTokenReserves,
    virtualQuoteReserves: input.virtualQuoteReserves,
    realTokenReserves: input.complete ? 0n : 1n,
    realQuoteReserves: 0n,
    tokenTotalSupply: 1_000_000_000_000_000n,
    complete: input.complete ?? false,
  });
  const prefixBytes = prefix instanceof Uint8Array ? prefix : Uint8Array.from(prefix);
  if (!input.quoteMint) {
    return prefixBytes;
  }
  const extra = new Uint8Array(32 + 1 + 1 + 32);
  extra.set(addressEncoder.encode(SYSTEM_PROGRAM_ID), 0);
  extra.set(addressEncoder.encode(input.quoteMint), 34);
  const data = new Uint8Array(prefixBytes.length + extra.length);
  data.set(prefixBytes, 0);
  data.set(extra, prefixBytes.length);
  return data;
}

async function decode(
  input: PoolAccountInput,
  context: DecodeContext,
): Promise<VenueResult<PoolDecode>> {
  if (input.owner !== PUMPFUN_PROGRAM_ID) {
    return err(
      new VenueError('unknownOwner', 'Account owner is not Pump.fun', {
        venue: 'pumpfun',
        pool: input.pool,
      }),
    );
  }
  const decoded = catchDecode('pumpfun', input.pool, () => decodePumpfunAccount(input.data));
  if (!decoded.ok) return decoded;
  const tokenMint = resolvePumpfunTokenMint(decoded.value.quoteMint, context.orientation);
  if (!tokenMint) {
    return err(
      new VenueError(
        'missingMint',
        'Pump.fun bonding curve accounts do not store the token mint; configure baseMint or quoteMint',
        { venue: 'pumpfun', pool: input.pool },
      ),
    );
  }
  return assemblePool({
    venue: 'pumpfun',
    pool: input.pool,
    slot: input.slot,
    mintA: tokenMint,
    mintB: decoded.value.quoteMint,
    amountA: decoded.value.virtualTokenReserves,
    amountB: decoded.value.virtualQuoteReserves,
    complete: decoded.value.complete,
    context,
  });
}

function resolvePumpfunTokenMint(
  quoteMint: Address,
  orientation: DecodeContext['orientation'],
): Address | undefined {
  if (orientation?.baseMint && orientation.baseMint !== quoteMint) {
    return orientation.baseMint;
  }
  if (orientation?.quoteMint && orientation.quoteMint !== quoteMint) {
    return orientation.quoteMint;
  }
  return undefined;
}

export const pumpfunAdapter: VenueAdapter = {
  venue: 'pumpfun',
  programId: PUMPFUN_PROGRAM_ID,
  decode,
};
