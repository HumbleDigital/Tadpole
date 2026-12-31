// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Layout source: https://docs.meteora.ag/developer-guides/dlmm/program/accounts
// Price formula: https://docs.meteora.ag/developer-guides/dlmm/formulas
// IDL: https://github.com/MeteoraAg/dlmm-sdk/blob/main/idls/dlmm.json
// Spot price is (1 + binStep/10000)^activeId, decimal-adjusted as token Y per token X.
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
  i64Decoder,
  i64Encoder,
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
import { dlmmUiPriceYPerX } from './pricing.js';
import { readVaultAmount } from './vaults.js';
import type { DecodeContext, PoolAccountInput, PoolDecode, VenueAdapter } from './types.js';

export const METEORA_DLMM_PROGRAM_ID = address('LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo');
export const METEORA_DLMM_PAIR_DISCRIMINATOR = Uint8Array.from([33, 11, 49, 98, 181, 101, 177, 13]);
export const METEORA_DLMM_MIN_BIN_ID = -443636;
export const METEORA_DLMM_MAX_BIN_ID = 443636;

const staticParametersDecoder = getStructDecoder([
  ['baseFactor', u16Decoder],
  ['filterPeriod', u16Decoder],
  ['decayPeriod', u16Decoder],
  ['reductionFactor', u16Decoder],
  ['variableFeeControl', u32Decoder],
  ['maxVolatilityAccumulator', u32Decoder],
  ['minBinId', i32Decoder],
  ['maxBinId', i32Decoder],
  ['protocolShare', u16Decoder],
  ['baseFeePowerFactor', u8Decoder],
  ['functionType', u8Decoder],
  ['collectFeeMode', u8Decoder],
  ['padding', fixDecoderSize(getBytesDecoder(), 3)],
]);
const staticParametersEncoder = getStructEncoder([
  ['baseFactor', u16Encoder],
  ['filterPeriod', u16Encoder],
  ['decayPeriod', u16Encoder],
  ['reductionFactor', u16Encoder],
  ['variableFeeControl', u32Encoder],
  ['maxVolatilityAccumulator', u32Encoder],
  ['minBinId', i32Encoder],
  ['maxBinId', i32Encoder],
  ['protocolShare', u16Encoder],
  ['baseFeePowerFactor', u8Encoder],
  ['functionType', u8Encoder],
  ['collectFeeMode', u8Encoder],
  ['padding', fixEncoderSize(getBytesEncoder(), 3)],
]);

const variableParametersDecoder = getStructDecoder([
  ['volatilityAccumulator', u32Decoder],
  ['volatilityReference', u32Decoder],
  ['indexReference', i32Decoder],
  ['padding', fixDecoderSize(getBytesDecoder(), 4)],
  ['lastUpdateTimestamp', i64Decoder],
  ['padding1', fixDecoderSize(getBytesDecoder(), 8)],
]);
const variableParametersEncoder = getStructEncoder([
  ['volatilityAccumulator', u32Encoder],
  ['volatilityReference', u32Encoder],
  ['indexReference', i32Encoder],
  ['padding', fixEncoderSize(getBytesEncoder(), 4)],
  ['lastUpdateTimestamp', i64Encoder],
  ['padding1', fixEncoderSize(getBytesEncoder(), 8)],
]);

const protocolFeeDecoder = getStructDecoder([
  ['amountX', u64Decoder],
  ['amountY', u64Decoder],
]);
const protocolFeeEncoder = getStructEncoder([
  ['amountX', u64Encoder],
  ['amountY', u64Encoder],
]);

const rewardInfoDecoder = getStructDecoder([
  ['mint', addressDecoder],
  ['vault', addressDecoder],
  ['funder', addressDecoder],
  ['rewardDuration', u64Decoder],
  ['rewardDurationEnd', u64Decoder],
  ['rewardRate', u128Decoder],
  ['lastUpdateTime', u64Decoder],
  ['cumulativeSecondsWithEmptyLiquidityReward', u64Decoder],
]);
const rewardInfoEncoder = getStructEncoder([
  ['mint', addressEncoder],
  ['vault', addressEncoder],
  ['funder', addressEncoder],
  ['rewardDuration', u64Encoder],
  ['rewardDurationEnd', u64Encoder],
  ['rewardRate', u128Encoder],
  ['lastUpdateTime', u64Encoder],
  ['cumulativeSecondsWithEmptyLiquidityReward', u64Encoder],
]);

const pairDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['parameters', staticParametersDecoder],
  ['variableParameters', variableParametersDecoder],
  ['bumpSeed', fixDecoderSize(getBytesDecoder(), 1)],
  ['binStepSeed', fixDecoderSize(getBytesDecoder(), 2)],
  ['pairType', u8Decoder],
  ['activeId', i32Decoder],
  ['binStep', u16Decoder],
  ['status', u8Decoder],
  ['requireBaseFactorSeed', u8Decoder],
  ['baseFactorSeed', fixDecoderSize(getBytesDecoder(), 2)],
  ['activationType', u8Decoder],
  ['creatorPoolOnOffControl', u8Decoder],
  ['tokenXMint', addressDecoder],
  ['tokenYMint', addressDecoder],
  ['reserveX', addressDecoder],
  ['reserveY', addressDecoder],
  ['protocolFee', protocolFeeDecoder],
  ['padding1', fixDecoderSize(getBytesDecoder(), 32)],
  ['rewardInfos', getArrayDecoder(rewardInfoDecoder, { size: 2 })],
  ['oracle', addressDecoder],
  ['binArrayBitmap', getArrayDecoder(u64Decoder, { size: 16 })],
  ['lastUpdatedAt', i64Decoder],
  ['padding2', fixDecoderSize(getBytesDecoder(), 32)],
  ['preActivationSwapAddress', addressDecoder],
  ['baseKey', addressDecoder],
  ['activationPoint', u64Decoder],
  ['preActivationDuration', u64Decoder],
  ['padding3', fixDecoderSize(getBytesDecoder(), 8)],
  ['padding4', u64Decoder],
  ['creator', addressDecoder],
  ['tokenMintXProgramFlag', u8Decoder],
  ['tokenMintYProgramFlag', u8Decoder],
  ['version', u8Decoder],
  ['reserved', fixDecoderSize(getBytesDecoder(), 21)],
]);

const pairEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['parameters', staticParametersEncoder],
  ['variableParameters', variableParametersEncoder],
  ['bumpSeed', fixEncoderSize(getBytesEncoder(), 1)],
  ['binStepSeed', fixEncoderSize(getBytesEncoder(), 2)],
  ['pairType', u8Encoder],
  ['activeId', i32Encoder],
  ['binStep', u16Encoder],
  ['status', u8Encoder],
  ['requireBaseFactorSeed', u8Encoder],
  ['baseFactorSeed', fixEncoderSize(getBytesEncoder(), 2)],
  ['activationType', u8Encoder],
  ['creatorPoolOnOffControl', u8Encoder],
  ['tokenXMint', addressEncoder],
  ['tokenYMint', addressEncoder],
  ['reserveX', addressEncoder],
  ['reserveY', addressEncoder],
  ['protocolFee', protocolFeeEncoder],
  ['padding1', fixEncoderSize(getBytesEncoder(), 32)],
  ['rewardInfos', getArrayEncoder(rewardInfoEncoder, { size: 2 })],
  ['oracle', addressEncoder],
  ['binArrayBitmap', getArrayEncoder(u64Encoder, { size: 16 })],
  ['lastUpdatedAt', i64Encoder],
  ['padding2', fixEncoderSize(getBytesEncoder(), 32)],
  ['preActivationSwapAddress', addressEncoder],
  ['baseKey', addressEncoder],
  ['activationPoint', u64Encoder],
  ['preActivationDuration', u64Encoder],
  ['padding3', fixEncoderSize(getBytesEncoder(), 8)],
  ['padding4', u64Encoder],
  ['creator', addressEncoder],
  ['tokenMintXProgramFlag', u8Encoder],
  ['tokenMintYProgramFlag', u8Encoder],
  ['version', u8Encoder],
  ['reserved', fixEncoderSize(getBytesEncoder(), 21)],
]);

export const METEORA_DLMM_ACCOUNT_SIZE = pairDecoder.fixedSize;

export type MeteoraDlmmAccount = {
  readonly tokenXMint: Address;
  readonly tokenYMint: Address;
  readonly reserveX: Address;
  readonly reserveY: Address;
  readonly activeId: number;
  readonly binStep: number;
};

export function decodeMeteoraDlmmAccount(data: Uint8Array): MeteoraDlmmAccount {
  const discriminator = readDiscriminator(data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'Meteora DLMM account is truncated');
  }
  if (!bytesEqual(discriminator, METEORA_DLMM_PAIR_DISCRIMINATOR)) {
    throw new VenueError('wrongDiscriminator', 'Meteora DLMM discriminator does not match LbPair');
  }
  if (data.length < METEORA_DLMM_ACCOUNT_SIZE) {
    throw new VenueError('truncatedData', 'Meteora DLMM account is truncated');
  }
  const decoded = pairDecoder.decode(data.subarray(0, METEORA_DLMM_ACCOUNT_SIZE));
  if (decoded.binStep <= 0) {
    throw new VenueError('decodeFailed', 'Meteora DLMM bin step must be positive');
  }
  if (decoded.activeId < METEORA_DLMM_MIN_BIN_ID || decoded.activeId > METEORA_DLMM_MAX_BIN_ID) {
    throw new VenueError('decodeFailed', 'Meteora DLMM active id is outside the protocol range');
  }
  return {
    tokenXMint: decoded.tokenXMint,
    tokenYMint: decoded.tokenYMint,
    reserveX: decoded.reserveX,
    reserveY: decoded.reserveY,
    activeId: decoded.activeId,
    binStep: decoded.binStep,
  };
}

function emptyReward() {
  const dummy = address('11111111111111111111111111111111');
  return {
    mint: dummy,
    vault: dummy,
    funder: dummy,
    rewardDuration: 0n,
    rewardDurationEnd: 0n,
    rewardRate: 0n,
    lastUpdateTime: 0n,
    cumulativeSecondsWithEmptyLiquidityReward: 0n,
  };
}

export function encodeMeteoraDlmmAccount(input: {
  readonly tokenXMint: Address;
  readonly tokenYMint: Address;
  readonly reserveX: Address;
  readonly reserveY: Address;
  readonly activeId: number;
  readonly binStep: number;
}): Uint8Array {
  const dummy = address('11111111111111111111111111111111');
  return encodedBytes(
    pairEncoder.encode({
      discriminator: METEORA_DLMM_PAIR_DISCRIMINATOR,
      parameters: {
        baseFactor: 0,
        filterPeriod: 0,
        decayPeriod: 0,
        reductionFactor: 0,
        variableFeeControl: 0,
        maxVolatilityAccumulator: 0,
        minBinId: METEORA_DLMM_MIN_BIN_ID,
        maxBinId: METEORA_DLMM_MAX_BIN_ID,
        protocolShare: 0,
        baseFeePowerFactor: 0,
        functionType: 0,
        collectFeeMode: 0,
        padding: new Uint8Array(3),
      },
      variableParameters: {
        volatilityAccumulator: 0,
        volatilityReference: 0,
        indexReference: 0,
        padding: new Uint8Array(4),
        lastUpdateTimestamp: 0n,
        padding1: new Uint8Array(8),
      },
      bumpSeed: Uint8Array.from([255]),
      binStepSeed: Uint8Array.from([0, 0]),
      pairType: 0,
      activeId: input.activeId,
      binStep: input.binStep,
      status: 0,
      requireBaseFactorSeed: 0,
      baseFactorSeed: Uint8Array.from([0, 0]),
      activationType: 0,
      creatorPoolOnOffControl: 0,
      tokenXMint: input.tokenXMint,
      tokenYMint: input.tokenYMint,
      reserveX: input.reserveX,
      reserveY: input.reserveY,
      protocolFee: { amountX: 0n, amountY: 0n },
      padding1: new Uint8Array(32),
      rewardInfos: [emptyReward(), emptyReward()],
      oracle: dummy,
      binArrayBitmap: Array.from({ length: 16 }, () => 0n),
      lastUpdatedAt: 0n,
      padding2: new Uint8Array(32),
      preActivationSwapAddress: dummy,
      baseKey: dummy,
      activationPoint: 0n,
      preActivationDuration: 0n,
      padding3: new Uint8Array(8),
      padding4: 0n,
      creator: dummy,
      tokenMintXProgramFlag: 0,
      tokenMintYProgramFlag: 0,
      version: 1,
      reserved: new Uint8Array(21),
    }),
  );
}

async function decode(
  input: PoolAccountInput,
  context: DecodeContext,
): Promise<VenueResult<PoolDecode>> {
  if (input.owner !== METEORA_DLMM_PROGRAM_ID) {
    return err(
      new VenueError('unknownOwner', 'Account owner is not Meteora DLMM', {
        venue: 'meteora-dlmm',
        pool: input.pool,
      }),
    );
  }
  const decoded = catchDecode('meteora-dlmm', input.pool, () =>
    decodeMeteoraDlmmAccount(input.data),
  );
  if (!decoded.ok) return decoded;
  try {
    const [amountX, amountY] = await Promise.all([
      readVaultAmount(context.accounts, decoded.value.reserveX, decoded.value.tokenXMint),
      readVaultAmount(context.accounts, decoded.value.reserveY, decoded.value.tokenYMint),
    ]);
    return assemblePricedPool({
      venue: 'meteora-dlmm',
      pool: input.pool,
      slot: input.slot,
      mintA: decoded.value.tokenXMint,
      mintB: decoded.value.tokenYMint,
      amountA: amountX,
      amountB: amountY,
      priceMintBPerMintA: (decimalsX, decimalsY) =>
        dlmmUiPriceYPerX(decoded.value.activeId, decoded.value.binStep, decimalsX, decimalsY),
      complete: false,
      context,
    });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, { venue: 'meteora-dlmm', pool: input.pool }),
      );
    }
    const message = error instanceof Error ? error.message : 'Meteora DLMM decode failed';
    return err(
      new VenueError('decodeFailed', message, { venue: 'meteora-dlmm', pool: input.pool }),
    );
  }
}

export const meteoraDlmmAdapter: VenueAdapter = {
  venue: 'meteora-dlmm',
  programId: METEORA_DLMM_PROGRAM_ID,
  decode,
};
