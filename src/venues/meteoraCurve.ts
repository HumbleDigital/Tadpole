// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Layout source: https://docs.meteora.ag/developer-guides/dbc/program/accounts
// Program source: https://github.com/MeteoraAg/dynamic-bonding-curve-sdk
// VirtualPool stores the curve state; quote mint lives on PoolConfig.
// Spot price is sqrt_price (Q64.64 of sqrt(quote/base)), decimal-adjusted.
// is_migrated or migration_progress past the bonding curve sets complete.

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
  bytesEqual,
  encodedBytes,
  readDiscriminator,
  u128Decoder,
  u128Encoder,
  u16Decoder,
  u16Encoder,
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

export const METEORA_CURVE_PROGRAM_ID = address('dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN');
export const METEORA_CURVE_POOL_DISCRIMINATOR = Uint8Array.from([
  213, 224, 5, 209, 98, 69, 119, 92,
]);
export const METEORA_CURVE_TRANSFER_HOOK_POOL_DISCRIMINATOR = Uint8Array.from([
  237, 219, 184, 23, 42, 189, 169, 35,
]);
export const METEORA_CURVE_CONFIG_DISCRIMINATOR = Uint8Array.from([
  26, 108, 14, 123, 116, 230, 129, 43,
]);
export const METEORA_CURVE_CONFIG_WITH_TRANSFER_HOOK_DISCRIMINATOR = Uint8Array.from([
  40, 220, 194, 251, 41, 199, 123, 253,
]);

const volatilityDecoder = getStructDecoder([
  ['lastUpdateTimestamp', u64Decoder],
  ['padding', fixDecoderSize(getBytesDecoder(), 8)],
  ['sqrtPriceReference', u128Decoder],
  ['volatilityAccumulator', u128Decoder],
  ['volatilityReference', u128Decoder],
]);
const volatilityEncoder = getStructEncoder([
  ['lastUpdateTimestamp', u64Encoder],
  ['padding', fixEncoderSize(getBytesEncoder(), 8)],
  ['sqrtPriceReference', u128Encoder],
  ['volatilityAccumulator', u128Encoder],
  ['volatilityReference', u128Encoder],
]);

const metricsDecoder = getStructDecoder([
  ['totalProtocolBaseFee', u64Decoder],
  ['totalProtocolQuoteFee', u64Decoder],
  ['totalTradingBaseFee', u64Decoder],
  ['totalTradingQuoteFee', u64Decoder],
]);
const metricsEncoder = getStructEncoder([
  ['totalProtocolBaseFee', u64Encoder],
  ['totalProtocolQuoteFee', u64Encoder],
  ['totalTradingBaseFee', u64Encoder],
  ['totalTradingQuoteFee', u64Encoder],
]);

const poolStateDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['volatilityTracker', volatilityDecoder],
  ['config', addressDecoder],
  ['creator', addressDecoder],
  ['baseMint', addressDecoder],
  ['baseVault', addressDecoder],
  ['quoteVault', addressDecoder],
  ['baseReserve', u64Decoder],
  ['quoteReserve', u64Decoder],
  ['protocolBaseFee', u64Decoder],
  ['protocolQuoteFee', u64Decoder],
  ['partnerBaseFee', u64Decoder],
  ['partnerQuoteFee', u64Decoder],
  ['sqrtPrice', u128Decoder],
  ['activationPoint', u64Decoder],
  ['poolType', u8Decoder],
  ['isMigrated', u8Decoder],
  ['isPartnerWithdrawSurplus', u8Decoder],
  ['isProtocolWithdrawSurplus', u8Decoder],
  ['migrationProgress', u8Decoder],
  ['isWithdrawLeftover', u8Decoder],
  ['isCreatorWithdrawSurplus', u8Decoder],
  ['migrationFeeWithdrawStatus', u8Decoder],
  ['metrics', metricsDecoder],
  ['finishCurveTimestamp', u64Decoder],
  ['creatorBaseFee', u64Decoder],
  ['creatorQuoteFee', u64Decoder],
  ['legacyCreationFeeBits', u8Decoder],
  ['creationFeeBits', u8Decoder],
  ['hasSwap', u8Decoder],
  ['padding0', fixDecoderSize(getBytesDecoder(), 5)],
  ['protocolLiquidityMigrationFeeBps', u16Decoder],
  ['padding1', fixDecoderSize(getBytesDecoder(), 6)],
  ['protocolMigrationBaseFeeAmount', u64Decoder],
  ['protocolMigrationQuoteFeeAmount', u64Decoder],
  ['padding2', fixDecoderSize(getBytesDecoder(), 24)],
]);

const poolEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['volatilityTracker', volatilityEncoder],
  ['config', addressEncoder],
  ['creator', addressEncoder],
  ['baseMint', addressEncoder],
  ['baseVault', addressEncoder],
  ['quoteVault', addressEncoder],
  ['baseReserve', u64Encoder],
  ['quoteReserve', u64Encoder],
  ['protocolBaseFee', u64Encoder],
  ['protocolQuoteFee', u64Encoder],
  ['partnerBaseFee', u64Encoder],
  ['partnerQuoteFee', u64Encoder],
  ['sqrtPrice', u128Encoder],
  ['activationPoint', u64Encoder],
  ['poolType', u8Encoder],
  ['isMigrated', u8Encoder],
  ['isPartnerWithdrawSurplus', u8Encoder],
  ['isProtocolWithdrawSurplus', u8Encoder],
  ['migrationProgress', u8Encoder],
  ['isWithdrawLeftover', u8Encoder],
  ['isCreatorWithdrawSurplus', u8Encoder],
  ['migrationFeeWithdrawStatus', u8Encoder],
  ['metrics', metricsEncoder],
  ['finishCurveTimestamp', u64Encoder],
  ['creatorBaseFee', u64Encoder],
  ['creatorQuoteFee', u64Encoder],
  ['legacyCreationFeeBits', u8Encoder],
  ['creationFeeBits', u8Encoder],
  ['hasSwap', u8Encoder],
  ['padding0', fixEncoderSize(getBytesEncoder(), 5)],
  ['protocolLiquidityMigrationFeeBps', u16Encoder],
  ['padding1', fixEncoderSize(getBytesEncoder(), 6)],
  ['protocolMigrationBaseFeeAmount', u64Encoder],
  ['protocolMigrationQuoteFeeAmount', u64Encoder],
  ['padding2', fixEncoderSize(getBytesEncoder(), 24)],
]);

const configPrefixDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['quoteMint', addressDecoder],
]);
const configPrefixEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['quoteMint', addressEncoder],
]);

export const METEORA_CURVE_ACCOUNT_SIZE = poolStateDecoder.fixedSize;

export type MeteoraCurveAccount = {
  readonly config: Address;
  readonly baseMint: Address;
  readonly baseVault: Address;
  readonly quoteVault: Address;
  readonly sqrtPrice: bigint;
  readonly isMigrated: number;
  readonly migrationProgress: number;
};

function isPoolDiscriminator(discriminator: Uint8Array): boolean {
  return (
    bytesEqual(discriminator, METEORA_CURVE_POOL_DISCRIMINATOR) ||
    bytesEqual(discriminator, METEORA_CURVE_TRANSFER_HOOK_POOL_DISCRIMINATOR)
  );
}

export function decodeMeteoraCurveAccount(data: Uint8Array): MeteoraCurveAccount {
  const discriminator = readDiscriminator(data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'Meteora dynamic bonding curve account is truncated');
  }
  if (!isPoolDiscriminator(discriminator)) {
    throw new VenueError(
      'wrongDiscriminator',
      'Meteora dynamic bonding curve discriminator does not match VirtualPool',
    );
  }
  if (data.length < METEORA_CURVE_ACCOUNT_SIZE) {
    throw new VenueError('truncatedData', 'Meteora dynamic bonding curve account is truncated');
  }
  const decoded = poolStateDecoder.decode(data.subarray(0, METEORA_CURVE_ACCOUNT_SIZE));
  return {
    config: decoded.config,
    baseMint: decoded.baseMint,
    baseVault: decoded.baseVault,
    quoteVault: decoded.quoteVault,
    sqrtPrice: decoded.sqrtPrice,
    isMigrated: decoded.isMigrated,
    migrationProgress: decoded.migrationProgress,
  };
}

export function encodeMeteoraCurveAccount(input: {
  readonly config: Address;
  readonly baseMint: Address;
  readonly baseVault: Address;
  readonly quoteVault: Address;
  readonly sqrtPrice: bigint;
  readonly isMigrated?: number;
  readonly migrationProgress?: number;
  readonly discriminator?: Uint8Array;
}): Uint8Array {
  const dummy = address('11111111111111111111111111111111');
  return encodedBytes(
    poolEncoder.encode({
      discriminator: input.discriminator ?? METEORA_CURVE_POOL_DISCRIMINATOR,
      volatilityTracker: {
        lastUpdateTimestamp: 0n,
        padding: new Uint8Array(8),
        sqrtPriceReference: 0n,
        volatilityAccumulator: 0n,
        volatilityReference: 0n,
      },
      config: input.config,
      creator: dummy,
      baseMint: input.baseMint,
      baseVault: input.baseVault,
      quoteVault: input.quoteVault,
      baseReserve: 0n,
      quoteReserve: 0n,
      protocolBaseFee: 0n,
      protocolQuoteFee: 0n,
      partnerBaseFee: 0n,
      partnerQuoteFee: 0n,
      sqrtPrice: input.sqrtPrice,
      activationPoint: 0n,
      poolType: 0,
      isMigrated: input.isMigrated ?? 0,
      isPartnerWithdrawSurplus: 0,
      isProtocolWithdrawSurplus: 0,
      migrationProgress: input.migrationProgress ?? 0,
      isWithdrawLeftover: 0,
      isCreatorWithdrawSurplus: 0,
      migrationFeeWithdrawStatus: 0,
      metrics: {
        totalProtocolBaseFee: 0n,
        totalProtocolQuoteFee: 0n,
        totalTradingBaseFee: 0n,
        totalTradingQuoteFee: 0n,
      },
      finishCurveTimestamp: 0n,
      creatorBaseFee: 0n,
      creatorQuoteFee: 0n,
      legacyCreationFeeBits: 0,
      creationFeeBits: 0,
      hasSwap: 0,
      padding0: new Uint8Array(5),
      protocolLiquidityMigrationFeeBps: 0,
      padding1: new Uint8Array(6),
      protocolMigrationBaseFeeAmount: 0n,
      protocolMigrationQuoteFeeAmount: 0n,
      padding2: new Uint8Array(24),
    }),
  );
}

export function encodeMeteoraCurveConfig(quoteMint: Address): Uint8Array {
  return encodedBytes(
    configPrefixEncoder.encode({
      discriminator: METEORA_CURVE_CONFIG_DISCRIMINATOR,
      quoteMint,
    }),
  );
}

async function readQuoteMint(
  context: DecodeContext,
  config: Address,
  pool: Address,
): Promise<Address> {
  const account = await context.accounts.getAccountInfo(config);
  if (!account) {
    throw new VenueError('missingAccount', `Meteora curve config ${config} was not found`, {
      venue: 'meteora-curve',
      pool,
    });
  }
  if (account.owner !== METEORA_CURVE_PROGRAM_ID) {
    throw new VenueError('decodeFailed', 'Meteora curve config owner is not the DBC program', {
      venue: 'meteora-curve',
      pool,
    });
  }
  const discriminator = readDiscriminator(account.data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'Meteora curve config is truncated', {
      venue: 'meteora-curve',
      pool,
    });
  }
  if (
    !bytesEqual(discriminator, METEORA_CURVE_CONFIG_DISCRIMINATOR) &&
    !bytesEqual(discriminator, METEORA_CURVE_CONFIG_WITH_TRANSFER_HOOK_DISCRIMINATOR)
  ) {
    throw new VenueError('wrongDiscriminator', 'Meteora curve config discriminator mismatch', {
      venue: 'meteora-curve',
      pool,
    });
  }
  if (account.data.length < configPrefixDecoder.fixedSize) {
    throw new VenueError('truncatedData', 'Meteora curve config is truncated', {
      venue: 'meteora-curve',
      pool,
    });
  }
  return configPrefixDecoder.decode(account.data.subarray(0, configPrefixDecoder.fixedSize))
    .quoteMint;
}

async function decode(
  input: PoolAccountInput,
  context: DecodeContext,
): Promise<VenueResult<PoolDecode>> {
  if (input.owner !== METEORA_CURVE_PROGRAM_ID) {
    return err(
      new VenueError('unknownOwner', 'Account owner is not Meteora dynamic bonding curve', {
        venue: 'meteora-curve',
        pool: input.pool,
      }),
    );
  }
  const decoded = catchDecode('meteora-curve', input.pool, () =>
    decodeMeteoraCurveAccount(input.data),
  );
  if (!decoded.ok) return decoded;
  try {
    const quoteMint = await readQuoteMint(context, decoded.value.config, input.pool);
    const [baseAmount, quoteAmount] = await Promise.all([
      readVaultAmount(context.accounts, decoded.value.baseVault, decoded.value.baseMint),
      readVaultAmount(context.accounts, decoded.value.quoteVault, quoteMint),
    ]);
    const complete = decoded.value.isMigrated !== 0 || decoded.value.migrationProgress !== 0;
    return assemblePricedPool({
      venue: 'meteora-curve',
      pool: input.pool,
      slot: input.slot,
      mintA: decoded.value.baseMint,
      mintB: quoteMint,
      amountA: baseAmount,
      amountB: quoteAmount,
      priceMintBPerMintA: (baseDecimals, quoteDecimals) =>
        priceFromSqrtPriceX64(decoded.value.sqrtPrice, baseDecimals, quoteDecimals),
      complete,
      context,
    });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, { venue: 'meteora-curve', pool: input.pool }),
      );
    }
    const message =
      error instanceof Error ? error.message : 'Meteora dynamic bonding curve decode failed';
    return err(
      new VenueError('decodeFailed', message, { venue: 'meteora-curve', pool: input.pool }),
    );
  }
}

export const meteoraCurveAdapter: VenueAdapter = {
  venue: 'meteora-curve',
  programId: METEORA_CURVE_PROGRAM_ID,
  decode,
};
