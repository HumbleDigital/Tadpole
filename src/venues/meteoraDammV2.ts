// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Layout source: https://docs.meteora.ag/developer-guides/damm-v2/program/accounts
// Codec reference: https://github.com/MeteoraAg/damm-v2-sdk/blob/main/src/generated/accounts/pool.ts
// Spot price is sqrt_price (Q64.64 of sqrt(token_b/token_a)), decimal-adjusted.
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

export const METEORA_DAMM_V2_PROGRAM_ID = address('cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG');
export const METEORA_DAMM_V2_POOL_DISCRIMINATOR = Uint8Array.from([
  241, 154, 109, 4, 17, 177, 109, 188,
]);

const baseFeeDecoder = getStructDecoder([
  ['data', fixDecoderSize(getBytesDecoder(), 32)],
  ['padding1', u64Decoder],
]);
const baseFeeEncoder = getStructEncoder([
  ['data', fixEncoderSize(getBytesEncoder(), 32)],
  ['padding1', u64Encoder],
]);

const dynamicFeeDecoder = getStructDecoder([
  ['initialized', u8Decoder],
  ['padding', fixDecoderSize(getBytesDecoder(), 7)],
  ['maxVolatilityAccumulator', u32Decoder],
  ['variableFeeControl', u32Decoder],
  ['binStep', u16Decoder],
  ['filterPeriod', u16Decoder],
  ['decayPeriod', u16Decoder],
  ['reductionFactor', u16Decoder],
  ['lastUpdateTimestamp', u64Decoder],
  ['binStepU128', u128Decoder],
  ['sqrtPriceReference', u128Decoder],
  ['volatilityAccumulator', u128Decoder],
  ['volatilityReference', u128Decoder],
]);
const dynamicFeeEncoder = getStructEncoder([
  ['initialized', u8Encoder],
  ['padding', fixEncoderSize(getBytesEncoder(), 7)],
  ['maxVolatilityAccumulator', u32Encoder],
  ['variableFeeControl', u32Encoder],
  ['binStep', u16Encoder],
  ['filterPeriod', u16Encoder],
  ['decayPeriod', u16Encoder],
  ['reductionFactor', u16Encoder],
  ['lastUpdateTimestamp', u64Encoder],
  ['binStepU128', u128Encoder],
  ['sqrtPriceReference', u128Encoder],
  ['volatilityAccumulator', u128Encoder],
  ['volatilityReference', u128Encoder],
]);

const poolFeesDecoder = getStructDecoder([
  ['baseFee', baseFeeDecoder],
  ['protocolFeePercent', u8Decoder],
  ['padding0', u8Decoder],
  ['referralFeePercent', u8Decoder],
  ['padding1', fixDecoderSize(getBytesDecoder(), 3)],
  ['compoundingFeeBps', u16Decoder],
  ['dynamicFee', dynamicFeeDecoder],
  ['initSqrtPrice', u128Decoder],
]);
const poolFeesEncoder = getStructEncoder([
  ['baseFee', baseFeeEncoder],
  ['protocolFeePercent', u8Encoder],
  ['padding0', u8Encoder],
  ['referralFeePercent', u8Encoder],
  ['padding1', fixEncoderSize(getBytesEncoder(), 3)],
  ['compoundingFeeBps', u16Encoder],
  ['dynamicFee', dynamicFeeEncoder],
  ['initSqrtPrice', u128Encoder],
]);

const metricsDecoder = getStructDecoder([
  ['totalLpAFee', u128Decoder],
  ['totalLpBFee', u128Decoder],
  ['totalProtocolAFee', u64Decoder],
  ['totalProtocolBFee', u64Decoder],
  ['padding0', getArrayDecoder(u64Decoder, { size: 2 })],
  ['totalPosition', u64Decoder],
  ['padding', u64Decoder],
]);
const metricsEncoder = getStructEncoder([
  ['totalLpAFee', u128Encoder],
  ['totalLpBFee', u128Encoder],
  ['totalProtocolAFee', u64Encoder],
  ['totalProtocolBFee', u64Encoder],
  ['padding0', getArrayEncoder(u64Encoder, { size: 2 })],
  ['totalPosition', u64Encoder],
  ['padding', u64Encoder],
]);

const rewardInfoDecoder = getStructDecoder([
  ['initialized', u8Decoder],
  ['rewardTokenFlag', u8Decoder],
  ['padding0', fixDecoderSize(getBytesDecoder(), 6)],
  ['deadLiquidityRewardCheckpoint', u64Decoder],
  ['mint', addressDecoder],
  ['vault', addressDecoder],
  ['funder', addressDecoder],
  ['rewardDuration', u64Decoder],
  ['rewardDurationEnd', u64Decoder],
  ['rewardRate', u128Decoder],
  ['rewardPerTokenStored', fixDecoderSize(getBytesDecoder(), 32)],
  ['lastUpdateTime', u64Decoder],
  ['cumulativeSecondsWithEmptyLiquidityReward', u64Decoder],
]);
const rewardInfoEncoder = getStructEncoder([
  ['initialized', u8Encoder],
  ['rewardTokenFlag', u8Encoder],
  ['padding0', fixEncoderSize(getBytesEncoder(), 6)],
  ['deadLiquidityRewardCheckpoint', u64Encoder],
  ['mint', addressEncoder],
  ['vault', addressEncoder],
  ['funder', addressEncoder],
  ['rewardDuration', u64Encoder],
  ['rewardDurationEnd', u64Encoder],
  ['rewardRate', u128Encoder],
  ['rewardPerTokenStored', fixEncoderSize(getBytesEncoder(), 32)],
  ['lastUpdateTime', u64Encoder],
  ['cumulativeSecondsWithEmptyLiquidityReward', u64Encoder],
]);

const poolDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['poolFees', poolFeesDecoder],
  ['tokenAMint', addressDecoder],
  ['tokenBMint', addressDecoder],
  ['tokenAVault', addressDecoder],
  ['tokenBVault', addressDecoder],
  ['whitelistedVault', addressDecoder],
  ['padding0', fixDecoderSize(getBytesDecoder(), 32)],
  ['liquidity', u128Decoder],
  ['padding1', u128Decoder],
  ['protocolAFee', u64Decoder],
  ['protocolBFee', u64Decoder],
  ['deadLiquidityFeeCheckpoint', u64Decoder],
  ['padding2', fixDecoderSize(getBytesDecoder(), 8)],
  ['sqrtMinPrice', u128Decoder],
  ['sqrtMaxPrice', u128Decoder],
  ['sqrtPrice', u128Decoder],
  ['activationPoint', u64Decoder],
  ['activationType', u8Decoder],
  ['poolStatus', u8Decoder],
  ['tokenAFlag', u8Decoder],
  ['tokenBFlag', u8Decoder],
  ['collectFeeMode', u8Decoder],
  ['poolType', u8Decoder],
  ['feeVersion', u8Decoder],
  ['padding3', u8Decoder],
  ['feeAPerLiquidity', fixDecoderSize(getBytesDecoder(), 32)],
  ['feeBPerLiquidity', fixDecoderSize(getBytesDecoder(), 32)],
  ['permanentLockLiquidity', u128Decoder],
  ['metrics', metricsDecoder],
  ['creator', addressDecoder],
  ['tokenAAmount', u64Decoder],
  ['tokenBAmount', u64Decoder],
  ['layoutVersion', u8Decoder],
  ['padding4', fixDecoderSize(getBytesDecoder(), 7)],
  ['padding5', getArrayDecoder(u64Decoder, { size: 3 })],
  ['rewardInfos', getArrayDecoder(rewardInfoDecoder, { size: 2 })],
]);

const poolEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['poolFees', poolFeesEncoder],
  ['tokenAMint', addressEncoder],
  ['tokenBMint', addressEncoder],
  ['tokenAVault', addressEncoder],
  ['tokenBVault', addressEncoder],
  ['whitelistedVault', addressEncoder],
  ['padding0', fixEncoderSize(getBytesEncoder(), 32)],
  ['liquidity', u128Encoder],
  ['padding1', u128Encoder],
  ['protocolAFee', u64Encoder],
  ['protocolBFee', u64Encoder],
  ['deadLiquidityFeeCheckpoint', u64Encoder],
  ['padding2', fixEncoderSize(getBytesEncoder(), 8)],
  ['sqrtMinPrice', u128Encoder],
  ['sqrtMaxPrice', u128Encoder],
  ['sqrtPrice', u128Encoder],
  ['activationPoint', u64Encoder],
  ['activationType', u8Encoder],
  ['poolStatus', u8Encoder],
  ['tokenAFlag', u8Encoder],
  ['tokenBFlag', u8Encoder],
  ['collectFeeMode', u8Encoder],
  ['poolType', u8Encoder],
  ['feeVersion', u8Encoder],
  ['padding3', u8Encoder],
  ['feeAPerLiquidity', fixEncoderSize(getBytesEncoder(), 32)],
  ['feeBPerLiquidity', fixEncoderSize(getBytesEncoder(), 32)],
  ['permanentLockLiquidity', u128Encoder],
  ['metrics', metricsEncoder],
  ['creator', addressEncoder],
  ['tokenAAmount', u64Encoder],
  ['tokenBAmount', u64Encoder],
  ['layoutVersion', u8Encoder],
  ['padding4', fixEncoderSize(getBytesEncoder(), 7)],
  ['padding5', getArrayEncoder(u64Encoder, { size: 3 })],
  ['rewardInfos', getArrayEncoder(rewardInfoEncoder, { size: 2 })],
]);

export const METEORA_DAMM_V2_ACCOUNT_SIZE = poolDecoder.fixedSize;

export type MeteoraDammV2Account = {
  readonly tokenAMint: Address;
  readonly tokenBMint: Address;
  readonly tokenAVault: Address;
  readonly tokenBVault: Address;
  readonly sqrtPrice: bigint;
};

export function decodeMeteoraDammV2Account(data: Uint8Array): MeteoraDammV2Account {
  const discriminator = readDiscriminator(data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'Meteora DAMM v2 account is truncated');
  }
  if (!bytesEqual(discriminator, METEORA_DAMM_V2_POOL_DISCRIMINATOR)) {
    throw new VenueError('wrongDiscriminator', 'Meteora DAMM v2 discriminator does not match Pool');
  }
  if (data.length < METEORA_DAMM_V2_ACCOUNT_SIZE) {
    throw new VenueError('truncatedData', 'Meteora DAMM v2 account is truncated');
  }
  const decoded = poolDecoder.decode(data.subarray(0, METEORA_DAMM_V2_ACCOUNT_SIZE));
  return {
    tokenAMint: decoded.tokenAMint,
    tokenBMint: decoded.tokenBMint,
    tokenAVault: decoded.tokenAVault,
    tokenBVault: decoded.tokenBVault,
    sqrtPrice: decoded.sqrtPrice,
  };
}

function emptyFees() {
  return {
    baseFee: { data: new Uint8Array(32), padding1: 0n },
    protocolFeePercent: 0,
    padding0: 0,
    referralFeePercent: 0,
    padding1: Uint8Array.from([0, 0, 0]),
    compoundingFeeBps: 0,
    dynamicFee: {
      initialized: 0,
      padding: new Uint8Array(7),
      maxVolatilityAccumulator: 0,
      variableFeeControl: 0,
      binStep: 0,
      filterPeriod: 0,
      decayPeriod: 0,
      reductionFactor: 0,
      lastUpdateTimestamp: 0n,
      binStepU128: 0n,
      sqrtPriceReference: 0n,
      volatilityAccumulator: 0n,
      volatilityReference: 0n,
    },
    initSqrtPrice: 0n,
  };
}

function emptyReward() {
  const dummy = address('11111111111111111111111111111111');
  return {
    initialized: 0,
    rewardTokenFlag: 0,
    padding0: new Uint8Array(6),
    deadLiquidityRewardCheckpoint: 0n,
    mint: dummy,
    vault: dummy,
    funder: dummy,
    rewardDuration: 0n,
    rewardDurationEnd: 0n,
    rewardRate: 0n,
    rewardPerTokenStored: new Uint8Array(32),
    lastUpdateTime: 0n,
    cumulativeSecondsWithEmptyLiquidityReward: 0n,
  };
}

export function encodeMeteoraDammV2Account(input: {
  readonly tokenAMint: Address;
  readonly tokenBMint: Address;
  readonly tokenAVault: Address;
  readonly tokenBVault: Address;
  readonly sqrtPrice: bigint;
}): Uint8Array {
  const dummy = address('11111111111111111111111111111111');
  return encodedBytes(
    poolEncoder.encode({
      discriminator: METEORA_DAMM_V2_POOL_DISCRIMINATOR,
      poolFees: emptyFees(),
      tokenAMint: input.tokenAMint,
      tokenBMint: input.tokenBMint,
      tokenAVault: input.tokenAVault,
      tokenBVault: input.tokenBVault,
      whitelistedVault: dummy,
      padding0: new Uint8Array(32),
      liquidity: 0n,
      padding1: 0n,
      protocolAFee: 0n,
      protocolBFee: 0n,
      deadLiquidityFeeCheckpoint: 0n,
      padding2: new Uint8Array(8),
      sqrtMinPrice: 0n,
      sqrtMaxPrice: 0n,
      sqrtPrice: input.sqrtPrice,
      activationPoint: 0n,
      activationType: 0,
      poolStatus: 0,
      tokenAFlag: 0,
      tokenBFlag: 0,
      collectFeeMode: 0,
      poolType: 0,
      feeVersion: 1,
      padding3: 0,
      feeAPerLiquidity: new Uint8Array(32),
      feeBPerLiquidity: new Uint8Array(32),
      permanentLockLiquidity: 0n,
      metrics: {
        totalLpAFee: 0n,
        totalLpBFee: 0n,
        totalProtocolAFee: 0n,
        totalProtocolBFee: 0n,
        padding0: [0n, 0n],
        totalPosition: 0n,
        padding: 0n,
      },
      creator: dummy,
      tokenAAmount: 0n,
      tokenBAmount: 0n,
      layoutVersion: 1,
      padding4: new Uint8Array(7),
      padding5: [0n, 0n, 0n],
      rewardInfos: [emptyReward(), emptyReward()],
    }),
  );
}

async function decode(
  input: PoolAccountInput,
  context: DecodeContext,
): Promise<VenueResult<PoolDecode>> {
  if (input.owner !== METEORA_DAMM_V2_PROGRAM_ID) {
    return err(
      new VenueError('unknownOwner', 'Account owner is not Meteora DAMM v2', {
        venue: 'meteora-dyn-v2',
        pool: input.pool,
      }),
    );
  }
  const decoded = catchDecode('meteora-dyn-v2', input.pool, () =>
    decodeMeteoraDammV2Account(input.data),
  );
  if (!decoded.ok) return decoded;
  try {
    const [amountA, amountB] = await Promise.all([
      readVaultAmount(context.accounts, decoded.value.tokenAVault, decoded.value.tokenAMint),
      readVaultAmount(context.accounts, decoded.value.tokenBVault, decoded.value.tokenBMint),
    ]);
    return assemblePricedPool({
      venue: 'meteora-dyn-v2',
      pool: input.pool,
      slot: input.slot,
      mintA: decoded.value.tokenAMint,
      mintB: decoded.value.tokenBMint,
      amountA,
      amountB,
      priceMintBPerMintA: (decimalsA, decimalsB) =>
        priceFromSqrtPriceX64(decoded.value.sqrtPrice, decimalsA, decimalsB),
      complete: false,
      context,
    });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, { venue: 'meteora-dyn-v2', pool: input.pool }),
      );
    }
    const message = error instanceof Error ? error.message : 'Meteora DAMM v2 decode failed';
    return err(
      new VenueError('decodeFailed', message, { venue: 'meteora-dyn-v2', pool: input.pool }),
    );
  }
}

export const meteoraDammV2Adapter: VenueAdapter = {
  venue: 'meteora-dyn-v2',
  programId: METEORA_DAMM_V2_PROGRAM_ID,
  decode,
};
