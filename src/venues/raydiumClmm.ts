// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Layout source: https://github.com/raydium-io/raydium-clmm/blob/master/programs/amm/src/states/pool.rs
// Spot price is sqrt_price_x64 (Q64.64 of sqrt(token_1/token_0)), decimal-adjusted.
// Vault balances are reported as liquidity and are not used for the price.

import {
  address,
  fixDecoderSize,
  fixEncoderSize,
  getArrayDecoder,
  getArrayEncoder,
  getBytesDecoder,
  getBytesEncoder,
  getStructDecoder,
  getStructEncoder,
  type Address,
} from '@solana/kit';
import {
  addressDecoder,
  addressEncoder,
  bytesEqual,
  encodedBytes,
  i32Decoder,
  i32Encoder,
  readDiscriminator,
  u128Decoder,
  u128Encoder,
  u16Decoder,
  u16Encoder,
  u32Decoder,
  u32Encoder,
  u64Decoder,
  u64Encoder,
  u8Decoder,
  u8Encoder,
} from './codecs.js';
import { err, VenueError, type VenueResult } from './errors.js';
import { assemblePricedPool, catchDecode } from './assemble.js';
import { priceFromSqrtPriceX64 } from './pricing.js';
import { readVaultAmount } from './vaults.js';
import type { DecodeContext, PoolAccountInput, PoolDecode, VenueAdapter } from './types.js';

export const RAYDIUM_CLMM_PROGRAM_ID = address('CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK');
export const RAYDIUM_CLMM_POOL_DISCRIMINATOR = Uint8Array.from([
  247, 237, 227, 245, 215, 195, 222, 70,
]);

const rewardInfoDecoder = getStructDecoder([
  ['rewardState', u8Decoder],
  ['openTime', u64Decoder],
  ['endTime', u64Decoder],
  ['lastUpdateTime', u64Decoder],
  ['emissionsPerSecondX64', u128Decoder],
  ['rewardTotalEmissioned', u64Decoder],
  ['rewardClaimed', u64Decoder],
  ['tokenMint', addressDecoder],
  ['tokenVault', addressDecoder],
  ['authority', addressDecoder],
  ['rewardGrowthGlobalX64', u128Decoder],
]);

const rewardInfoEncoder = getStructEncoder([
  ['rewardState', u8Encoder],
  ['openTime', u64Encoder],
  ['endTime', u64Encoder],
  ['lastUpdateTime', u64Encoder],
  ['emissionsPerSecondX64', u128Encoder],
  ['rewardTotalEmissioned', u64Encoder],
  ['rewardClaimed', u64Encoder],
  ['tokenMint', addressEncoder],
  ['tokenVault', addressEncoder],
  ['authority', addressEncoder],
  ['rewardGrowthGlobalX64', u128Encoder],
]);

const dynamicFeeDecoder = getStructDecoder([
  ['filterPeriod', u16Decoder],
  ['decayPeriod', u16Decoder],
  ['reductionFactor', u16Decoder],
  ['dynamicFeeControl', u32Decoder],
  ['maxVolatilityAccumulator', u32Decoder],
  ['tickSpacingIndexReference', i32Decoder],
  ['volatilityReference', u32Decoder],
  ['volatilityAccumulator', u32Decoder],
  ['lastUpdateTimestamp', u64Decoder],
  ['padding', fixDecoderSize(getBytesDecoder(), 46)],
]);

const dynamicFeeEncoder = getStructEncoder([
  ['filterPeriod', u16Encoder],
  ['decayPeriod', u16Encoder],
  ['reductionFactor', u16Encoder],
  ['dynamicFeeControl', u32Encoder],
  ['maxVolatilityAccumulator', u32Encoder],
  ['tickSpacingIndexReference', i32Encoder],
  ['volatilityReference', u32Encoder],
  ['volatilityAccumulator', u32Encoder],
  ['lastUpdateTimestamp', u64Encoder],
  ['padding', fixEncoderSize(getBytesEncoder(), 46)],
]);

const poolDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['bump', fixDecoderSize(getBytesDecoder(), 1)],
  ['ammConfig', addressDecoder],
  ['owner', addressDecoder],
  ['tokenMint0', addressDecoder],
  ['tokenMint1', addressDecoder],
  ['tokenVault0', addressDecoder],
  ['tokenVault1', addressDecoder],
  ['observationKey', addressDecoder],
  ['mintDecimals0', u8Decoder],
  ['mintDecimals1', u8Decoder],
  ['tickSpacing', u16Decoder],
  ['liquidity', u128Decoder],
  ['sqrtPriceX64', u128Decoder],
  ['tickCurrent', i32Decoder],
  ['padding3', u16Decoder],
  ['padding4', u16Decoder],
  ['feeGrowthGlobal0X64', u128Decoder],
  ['feeGrowthGlobal1X64', u128Decoder],
  ['protocolFeesToken0', u64Decoder],
  ['protocolFeesToken1', u64Decoder],
  ['padding5', getArrayDecoder(u128Decoder, { size: 4 })],
  ['status', u8Decoder],
  ['feeOn', u8Decoder],
  ['seedIndex', fixDecoderSize(getBytesDecoder(), 2)],
  ['padding', fixDecoderSize(getBytesDecoder(), 4)],
  ['rewardInfos', getArrayDecoder(rewardInfoDecoder, { size: 3 })],
  ['tickArrayBitmap', getArrayDecoder(u64Decoder, { size: 16 })],
  ['padding6', getArrayDecoder(u64Decoder, { size: 4 })],
  ['fundFeesToken0', u64Decoder],
  ['fundFeesToken1', u64Decoder],
  ['openTime', u64Decoder],
  ['recentEpoch', u64Decoder],
  ['dynamicFeeInfo', dynamicFeeDecoder],
  ['padding1', getArrayDecoder(u64Decoder, { size: 14 })],
  ['padding2', getArrayDecoder(u64Decoder, { size: 32 })],
]);

const poolEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['bump', fixEncoderSize(getBytesEncoder(), 1)],
  ['ammConfig', addressEncoder],
  ['owner', addressEncoder],
  ['tokenMint0', addressEncoder],
  ['tokenMint1', addressEncoder],
  ['tokenVault0', addressEncoder],
  ['tokenVault1', addressEncoder],
  ['observationKey', addressEncoder],
  ['mintDecimals0', u8Encoder],
  ['mintDecimals1', u8Encoder],
  ['tickSpacing', u16Encoder],
  ['liquidity', u128Encoder],
  ['sqrtPriceX64', u128Encoder],
  ['tickCurrent', i32Encoder],
  ['padding3', u16Encoder],
  ['padding4', u16Encoder],
  ['feeGrowthGlobal0X64', u128Encoder],
  ['feeGrowthGlobal1X64', u128Encoder],
  ['protocolFeesToken0', u64Encoder],
  ['protocolFeesToken1', u64Encoder],
  ['padding5', getArrayEncoder(u128Encoder, { size: 4 })],
  ['status', u8Encoder],
  ['feeOn', u8Encoder],
  ['seedIndex', fixEncoderSize(getBytesEncoder(), 2)],
  ['padding', fixEncoderSize(getBytesEncoder(), 4)],
  ['rewardInfos', getArrayEncoder(rewardInfoEncoder, { size: 3 })],
  ['tickArrayBitmap', getArrayEncoder(u64Encoder, { size: 16 })],
  ['padding6', getArrayEncoder(u64Encoder, { size: 4 })],
  ['fundFeesToken0', u64Encoder],
  ['fundFeesToken1', u64Encoder],
  ['openTime', u64Encoder],
  ['recentEpoch', u64Encoder],
  ['dynamicFeeInfo', dynamicFeeEncoder],
  ['padding1', getArrayEncoder(u64Encoder, { size: 14 })],
  ['padding2', getArrayEncoder(u64Encoder, { size: 32 })],
]);

export const RAYDIUM_CLMM_ACCOUNT_SIZE = poolDecoder.fixedSize;

export type RaydiumClmmAccount = {
  readonly tokenMint0: Address;
  readonly tokenMint1: Address;
  readonly tokenVault0: Address;
  readonly tokenVault1: Address;
  readonly sqrtPriceX64: bigint;
};

export function decodeRaydiumClmmAccount(data: Uint8Array): RaydiumClmmAccount {
  const discriminator = readDiscriminator(data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'Raydium CLMM account is truncated');
  }
  if (!bytesEqual(discriminator, RAYDIUM_CLMM_POOL_DISCRIMINATOR)) {
    throw new VenueError(
      'wrongDiscriminator',
      'Raydium CLMM discriminator does not match PoolState',
    );
  }
  if (data.length < RAYDIUM_CLMM_ACCOUNT_SIZE) {
    throw new VenueError('truncatedData', 'Raydium CLMM account is truncated');
  }
  const decoded = poolDecoder.decode(data.subarray(0, RAYDIUM_CLMM_ACCOUNT_SIZE));
  return {
    tokenMint0: decoded.tokenMint0,
    tokenMint1: decoded.tokenMint1,
    tokenVault0: decoded.tokenVault0,
    tokenVault1: decoded.tokenVault1,
    sqrtPriceX64: decoded.sqrtPriceX64,
  };
}

function emptyReward() {
  const dummy = address('11111111111111111111111111111111');
  return {
    rewardState: 0,
    openTime: 0n,
    endTime: 0n,
    lastUpdateTime: 0n,
    emissionsPerSecondX64: 0n,
    rewardTotalEmissioned: 0n,
    rewardClaimed: 0n,
    tokenMint: dummy,
    tokenVault: dummy,
    authority: dummy,
    rewardGrowthGlobalX64: 0n,
  };
}

export function encodeRaydiumClmmAccount(input: {
  readonly tokenMint0: Address;
  readonly tokenMint1: Address;
  readonly tokenVault0: Address;
  readonly tokenVault1: Address;
  readonly sqrtPriceX64: bigint;
}): Uint8Array {
  const dummy = address('11111111111111111111111111111111');
  return encodedBytes(
    poolEncoder.encode({
      discriminator: RAYDIUM_CLMM_POOL_DISCRIMINATOR,
      bump: Uint8Array.from([255]),
      ammConfig: dummy,
      owner: dummy,
      tokenMint0: input.tokenMint0,
      tokenMint1: input.tokenMint1,
      tokenVault0: input.tokenVault0,
      tokenVault1: input.tokenVault1,
      observationKey: dummy,
      mintDecimals0: 0,
      mintDecimals1: 0,
      tickSpacing: 1,
      liquidity: 0n,
      sqrtPriceX64: input.sqrtPriceX64,
      tickCurrent: 0,
      padding3: 0,
      padding4: 0,
      feeGrowthGlobal0X64: 0n,
      feeGrowthGlobal1X64: 0n,
      protocolFeesToken0: 0n,
      protocolFeesToken1: 0n,
      padding5: [0n, 0n, 0n, 0n],
      status: 0,
      feeOn: 0,
      seedIndex: Uint8Array.from([0, 0]),
      padding: Uint8Array.from([0, 0, 0, 0]),
      rewardInfos: [emptyReward(), emptyReward(), emptyReward()],
      tickArrayBitmap: Array.from({ length: 16 }, () => 0n),
      padding6: [0n, 0n, 0n, 0n],
      fundFeesToken0: 0n,
      fundFeesToken1: 0n,
      openTime: 0n,
      recentEpoch: 0n,
      dynamicFeeInfo: {
        filterPeriod: 0,
        decayPeriod: 0,
        reductionFactor: 0,
        dynamicFeeControl: 0,
        maxVolatilityAccumulator: 0,
        tickSpacingIndexReference: 0,
        volatilityReference: 0,
        volatilityAccumulator: 0,
        lastUpdateTimestamp: 0n,
        padding: new Uint8Array(46),
      },
      padding1: Array.from({ length: 14 }, () => 0n),
      padding2: Array.from({ length: 32 }, () => 0n),
    }),
  );
}

async function decode(
  input: PoolAccountInput,
  context: DecodeContext,
): Promise<VenueResult<PoolDecode>> {
  if (input.owner !== RAYDIUM_CLMM_PROGRAM_ID) {
    return err(
      new VenueError('unknownOwner', 'Account owner is not Raydium CLMM', {
        venue: 'raydium-clmm',
        pool: input.pool,
      }),
    );
  }
  const decoded = catchDecode('raydium-clmm', input.pool, () =>
    decodeRaydiumClmmAccount(input.data),
  );
  if (!decoded.ok) return decoded;
  try {
    const [amount0, amount1] = await Promise.all([
      readVaultAmount(context.accounts, decoded.value.tokenVault0, decoded.value.tokenMint0),
      readVaultAmount(context.accounts, decoded.value.tokenVault1, decoded.value.tokenMint1),
    ]);
    return assemblePricedPool({
      venue: 'raydium-clmm',
      pool: input.pool,
      slot: input.slot,
      mintA: decoded.value.tokenMint0,
      mintB: decoded.value.tokenMint1,
      amountA: amount0,
      amountB: amount1,
      priceMintBPerMintA: (decimals0, decimals1) =>
        priceFromSqrtPriceX64(decoded.value.sqrtPriceX64, decimals0, decimals1),
      complete: false,
      context,
    });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, { venue: 'raydium-clmm', pool: input.pool }),
      );
    }
    const message = error instanceof Error ? error.message : 'Raydium CLMM decode failed';
    return err(
      new VenueError('decodeFailed', message, { venue: 'raydium-clmm', pool: input.pool }),
    );
  }
}

export const raydiumClmmAdapter: VenueAdapter = {
  venue: 'raydium-clmm',
  programId: RAYDIUM_CLMM_PROGRAM_ID,
  decode,
};
