// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Layout source: https://github.com/raydium-io/raydium-cp-swap/blob/master/programs/cp-swap/src/states/pool.rs
// Effective reserves subtract protocol, fund, and creator fees via vault_amount_without_fee.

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
  u8Decoder,
  u8Encoder,
} from './codecs.js';
import { err, VenueError, type VenueResult } from './errors.js';
import { assemblePool, catchDecode } from './assemble.js';
import { readVaultAmount } from './vaults.js';
import type { DecodeContext, PoolAccountInput, PoolDecode, VenueAdapter } from './types.js';

export const RAYDIUM_CPMM_PROGRAM_ID = address('CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C');
export const RAYDIUM_CPMM_POOL_DISCRIMINATOR = Uint8Array.from([
  247, 237, 227, 245, 215, 195, 222, 70,
]);
export const RAYDIUM_CPMM_ACCOUNT_SIZE = 637;

const poolDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['ammConfig', addressDecoder],
  ['poolCreator', addressDecoder],
  ['token0Vault', addressDecoder],
  ['token1Vault', addressDecoder],
  ['lpMint', addressDecoder],
  ['token0Mint', addressDecoder],
  ['token1Mint', addressDecoder],
  ['token0Program', addressDecoder],
  ['token1Program', addressDecoder],
  ['observationKey', addressDecoder],
  ['authBump', u8Decoder],
  ['status', u8Decoder],
  ['lpMintDecimals', u8Decoder],
  ['mint0Decimals', u8Decoder],
  ['mint1Decimals', u8Decoder],
  ['lpSupply', u64Decoder],
  ['protocolFeesToken0', u64Decoder],
  ['protocolFeesToken1', u64Decoder],
  ['fundFeesToken0', u64Decoder],
  ['fundFeesToken1', u64Decoder],
  ['openTime', u64Decoder],
  ['recentEpoch', u64Decoder],
  ['creatorFeeOn', u8Decoder],
  ['enableCreatorFee', boolDecoder],
  ['padding1a', u8Decoder],
  ['padding1b', u8Decoder],
  ['padding1c', u8Decoder],
  ['padding1d', u8Decoder],
  ['padding1e', u8Decoder],
  ['padding1f', u8Decoder],
  ['creatorFeesToken0', u64Decoder],
  ['creatorFeesToken1', u64Decoder],
]);

const poolEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['ammConfig', addressEncoder],
  ['poolCreator', addressEncoder],
  ['token0Vault', addressEncoder],
  ['token1Vault', addressEncoder],
  ['lpMint', addressEncoder],
  ['token0Mint', addressEncoder],
  ['token1Mint', addressEncoder],
  ['token0Program', addressEncoder],
  ['token1Program', addressEncoder],
  ['observationKey', addressEncoder],
  ['authBump', u8Encoder],
  ['status', u8Encoder],
  ['lpMintDecimals', u8Encoder],
  ['mint0Decimals', u8Encoder],
  ['mint1Decimals', u8Encoder],
  ['lpSupply', u64Encoder],
  ['protocolFeesToken0', u64Encoder],
  ['protocolFeesToken1', u64Encoder],
  ['fundFeesToken0', u64Encoder],
  ['fundFeesToken1', u64Encoder],
  ['openTime', u64Encoder],
  ['recentEpoch', u64Encoder],
  ['creatorFeeOn', u8Encoder],
  ['enableCreatorFee', boolEncoder],
  ['padding1a', u8Encoder],
  ['padding1b', u8Encoder],
  ['padding1c', u8Encoder],
  ['padding1d', u8Encoder],
  ['padding1e', u8Encoder],
  ['padding1f', u8Encoder],
  ['creatorFeesToken0', u64Encoder],
  ['creatorFeesToken1', u64Encoder],
]);

export type RaydiumCpmmAccount = {
  readonly token0Vault: Address;
  readonly token1Vault: Address;
  readonly token0Mint: Address;
  readonly token1Mint: Address;
  readonly protocolFeesToken0: bigint;
  readonly protocolFeesToken1: bigint;
  readonly fundFeesToken0: bigint;
  readonly fundFeesToken1: bigint;
  readonly creatorFeesToken0: bigint;
  readonly creatorFeesToken1: bigint;
};

export function decodeRaydiumCpmmAccount(data: Uint8Array): RaydiumCpmmAccount {
  const discriminator = readDiscriminator(data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'Raydium CPMM account is truncated');
  }
  if (!bytesEqual(discriminator, RAYDIUM_CPMM_POOL_DISCRIMINATOR)) {
    throw new VenueError(
      'wrongDiscriminator',
      'Raydium CPMM discriminator does not match PoolState',
    );
  }
  if (data.length < RAYDIUM_CPMM_ACCOUNT_SIZE) {
    throw new VenueError('truncatedData', 'Raydium CPMM account is truncated');
  }
  const decoded = poolDecoder.decode(data.subarray(0, poolDecoder.fixedSize));
  return {
    token0Vault: decoded.token0Vault,
    token1Vault: decoded.token1Vault,
    token0Mint: decoded.token0Mint,
    token1Mint: decoded.token1Mint,
    protocolFeesToken0: decoded.protocolFeesToken0,
    protocolFeesToken1: decoded.protocolFeesToken1,
    fundFeesToken0: decoded.fundFeesToken0,
    fundFeesToken1: decoded.fundFeesToken1,
    creatorFeesToken0: decoded.creatorFeesToken0,
    creatorFeesToken1: decoded.creatorFeesToken1,
  };
}

export function encodeRaydiumCpmmAccount(input: {
  readonly token0Vault: Address;
  readonly token1Vault: Address;
  readonly token0Mint: Address;
  readonly token1Mint: Address;
  readonly protocolFeesToken0?: bigint;
  readonly protocolFeesToken1?: bigint;
  readonly fundFeesToken0?: bigint;
  readonly fundFeesToken1?: bigint;
  readonly creatorFeesToken0?: bigint;
  readonly creatorFeesToken1?: bigint;
}): Uint8Array {
  const dummy = address('11111111111111111111111111111111');
  const prefix = poolEncoder.encode({
    discriminator: RAYDIUM_CPMM_POOL_DISCRIMINATOR,
    ammConfig: dummy,
    poolCreator: dummy,
    token0Vault: input.token0Vault,
    token1Vault: input.token1Vault,
    lpMint: dummy,
    token0Mint: input.token0Mint,
    token1Mint: input.token1Mint,
    token0Program: dummy,
    token1Program: dummy,
    observationKey: dummy,
    authBump: 255,
    status: 0,
    lpMintDecimals: 9,
    mint0Decimals: 0,
    mint1Decimals: 0,
    lpSupply: 0n,
    protocolFeesToken0: input.protocolFeesToken0 ?? 0n,
    protocolFeesToken1: input.protocolFeesToken1 ?? 0n,
    fundFeesToken0: input.fundFeesToken0 ?? 0n,
    fundFeesToken1: input.fundFeesToken1 ?? 0n,
    openTime: 0n,
    recentEpoch: 0n,
    creatorFeeOn: 0,
    enableCreatorFee: false,
    padding1a: 0,
    padding1b: 0,
    padding1c: 0,
    padding1d: 0,
    padding1e: 0,
    padding1f: 0,
    creatorFeesToken0: input.creatorFeesToken0 ?? 0n,
    creatorFeesToken1: input.creatorFeesToken1 ?? 0n,
  });
  const data = new Uint8Array(RAYDIUM_CPMM_ACCOUNT_SIZE);
  data.set(prefix instanceof Uint8Array ? prefix : Uint8Array.from(prefix), 0);
  return data;
}

function subtractFees(vault: bigint, fees: bigint, pool: Address): bigint {
  if (vault < fees) {
    throw new VenueError('decodeFailed', 'Raydium CPMM vault balance is below accrued fees', {
      venue: 'raydium-cpmm',
      pool,
    });
  }
  return vault - fees;
}

async function decode(
  input: PoolAccountInput,
  context: DecodeContext,
): Promise<VenueResult<PoolDecode>> {
  if (input.owner !== RAYDIUM_CPMM_PROGRAM_ID) {
    return err(
      new VenueError('unknownOwner', 'Account owner is not Raydium CPMM', {
        venue: 'raydium-cpmm',
        pool: input.pool,
      }),
    );
  }
  const decoded = catchDecode('raydium-cpmm', input.pool, () =>
    decodeRaydiumCpmmAccount(input.data),
  );
  if (!decoded.ok) return decoded;
  try {
    const [vault0, vault1] = await Promise.all([
      readVaultAmount(context.accounts, decoded.value.token0Vault, decoded.value.token0Mint),
      readVaultAmount(context.accounts, decoded.value.token1Vault, decoded.value.token1Mint),
    ]);
    const fees0 =
      decoded.value.protocolFeesToken0 +
      decoded.value.fundFeesToken0 +
      decoded.value.creatorFeesToken0;
    const fees1 =
      decoded.value.protocolFeesToken1 +
      decoded.value.fundFeesToken1 +
      decoded.value.creatorFeesToken1;
    return assemblePool({
      venue: 'raydium-cpmm',
      pool: input.pool,
      slot: input.slot,
      mintA: decoded.value.token0Mint,
      mintB: decoded.value.token1Mint,
      amountA: subtractFees(vault0, fees0, input.pool),
      amountB: subtractFees(vault1, fees1, input.pool),
      complete: false,
      context,
    });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, { venue: 'raydium-cpmm', pool: input.pool }),
      );
    }
    const message = error instanceof Error ? error.message : 'Raydium CPMM decode failed';
    return err(
      new VenueError('decodeFailed', message, { venue: 'raydium-cpmm', pool: input.pool }),
    );
  }
}

export const raydiumCpmmAdapter: VenueAdapter = {
  venue: 'raydium-cpmm',
  programId: RAYDIUM_CPMM_PROGRAM_ID,
  decode,
};
