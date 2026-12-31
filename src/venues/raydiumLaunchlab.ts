// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Layout source: https://docs.raydium.io/products/launchlab/accounts
// Curve formulas: https://docs.raydium.io/products/launchlab/bonding-curve
// CPI mirror: https://github.com/raydium-io/raydium-cpi/blob/master/programs/launch-cpi/src/states.rs
// Constant-product spot uses (virtual_quote + real_quote) / (virtual_base - real_base).
// Status 1 (Migrate) and 2 (Trade) set complete so later code can emit migrated and stop pricing.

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
  u16Decoder,
  u16Encoder,
  u64Decoder,
  u64Encoder,
  u8Decoder,
  u8Encoder,
} from './codecs.js';
import { err, VenueError, type VenueResult } from './errors.js';
import { assemblePricedPool, catchDecode } from './assemble.js';
import { uiPriceFromRawRatio } from './pricing.js';
import { readVaultAmount } from './vaults.js';
import type { DecodeContext, PoolAccountInput, PoolDecode, VenueAdapter } from './types.js';

export const RAYDIUM_LAUNCHLAB_PROGRAM_ID = address('LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj');
export const RAYDIUM_LAUNCHLAB_POOL_DISCRIMINATOR = Uint8Array.from([
  247, 237, 227, 245, 215, 195, 222, 70,
]);
export const RAYDIUM_LAUNCHLAB_GLOBAL_CONFIG_DISCRIMINATOR = Uint8Array.from([
  149, 8, 156, 202, 160, 252, 176, 217,
]);

export const LAUNCHLAB_STATUS_FUND = 0;
export const LAUNCHLAB_STATUS_MIGRATE = 1;
export const LAUNCHLAB_STATUS_TRADE = 2;
export const LAUNCHLAB_CURVE_CONSTANT = 0;
export const LAUNCHLAB_CURVE_FIXED = 1;
export const LAUNCHLAB_CURVE_LINEAR = 2;

const vestingDecoder = getStructDecoder([
  ['totalLockedAmount', u64Decoder],
  ['cliffPeriod', u64Decoder],
  ['unlockPeriod', u64Decoder],
  ['startTime', u64Decoder],
  ['allocatedShareAmount', u64Decoder],
]);
const vestingEncoder = getStructEncoder([
  ['totalLockedAmount', u64Encoder],
  ['cliffPeriod', u64Encoder],
  ['unlockPeriod', u64Encoder],
  ['startTime', u64Encoder],
  ['allocatedShareAmount', u64Encoder],
]);

const poolDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['epoch', u64Decoder],
  ['authBump', u8Decoder],
  ['status', u8Decoder],
  ['baseDecimals', u8Decoder],
  ['quoteDecimals', u8Decoder],
  ['migrateType', u8Decoder],
  ['supply', u64Decoder],
  ['totalBaseSell', u64Decoder],
  ['virtualBase', u64Decoder],
  ['virtualQuote', u64Decoder],
  ['realBase', u64Decoder],
  ['realQuote', u64Decoder],
  ['totalQuoteFundRaising', u64Decoder],
  ['quoteProtocolFee', u64Decoder],
  ['platformFee', u64Decoder],
  ['migrateFee', u64Decoder],
  ['vestingSchedule', vestingDecoder],
  ['globalConfig', addressDecoder],
  ['platformConfig', addressDecoder],
  ['baseMint', addressDecoder],
  ['quoteMint', addressDecoder],
  ['baseVault', addressDecoder],
  ['quoteVault', addressDecoder],
  ['creator', addressDecoder],
  ['tokenProgramFlag', u8Decoder],
  ['ammCreatorFeeOn', u8Decoder],
  ['platformVestingShare', u64Decoder],
  ['padding', fixDecoderSize(getBytesDecoder(), 54)],
]);

const poolEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['epoch', u64Encoder],
  ['authBump', u8Encoder],
  ['status', u8Encoder],
  ['baseDecimals', u8Encoder],
  ['quoteDecimals', u8Encoder],
  ['migrateType', u8Encoder],
  ['supply', u64Encoder],
  ['totalBaseSell', u64Encoder],
  ['virtualBase', u64Encoder],
  ['virtualQuote', u64Encoder],
  ['realBase', u64Encoder],
  ['realQuote', u64Encoder],
  ['totalQuoteFundRaising', u64Encoder],
  ['quoteProtocolFee', u64Encoder],
  ['platformFee', u64Encoder],
  ['migrateFee', u64Encoder],
  ['vestingSchedule', vestingEncoder],
  ['globalConfig', addressEncoder],
  ['platformConfig', addressEncoder],
  ['baseMint', addressEncoder],
  ['quoteMint', addressEncoder],
  ['baseVault', addressEncoder],
  ['quoteVault', addressEncoder],
  ['creator', addressEncoder],
  ['tokenProgramFlag', u8Encoder],
  ['ammCreatorFeeOn', u8Encoder],
  ['platformVestingShare', u64Encoder],
  ['padding', fixEncoderSize(getBytesEncoder(), 54)],
]);

const globalConfigPrefixDecoder = getStructDecoder([
  ['discriminator', fixDecoderSize(getBytesDecoder(), 8)],
  ['epoch', u64Decoder],
  ['curveType', u8Decoder],
  ['index', u16Decoder],
]);
const globalConfigPrefixEncoder = getStructEncoder([
  ['discriminator', fixEncoderSize(getBytesEncoder(), 8)],
  ['epoch', u64Encoder],
  ['curveType', u8Encoder],
  ['index', u16Encoder],
]);

export const RAYDIUM_LAUNCHLAB_ACCOUNT_SIZE = poolDecoder.fixedSize;

export type RaydiumLaunchlabAccount = {
  readonly status: number;
  readonly virtualBase: bigint;
  readonly virtualQuote: bigint;
  readonly realBase: bigint;
  readonly realQuote: bigint;
  readonly globalConfig: Address;
  readonly baseMint: Address;
  readonly quoteMint: Address;
  readonly baseVault: Address;
  readonly quoteVault: Address;
};

export function decodeRaydiumLaunchlabAccount(data: Uint8Array): RaydiumLaunchlabAccount {
  const discriminator = readDiscriminator(data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'Raydium LaunchLab account is truncated');
  }
  if (!bytesEqual(discriminator, RAYDIUM_LAUNCHLAB_POOL_DISCRIMINATOR)) {
    throw new VenueError(
      'wrongDiscriminator',
      'Raydium LaunchLab discriminator does not match PoolState',
    );
  }
  if (data.length < RAYDIUM_LAUNCHLAB_ACCOUNT_SIZE) {
    throw new VenueError('truncatedData', 'Raydium LaunchLab account is truncated');
  }
  const decoded = poolDecoder.decode(data.subarray(0, RAYDIUM_LAUNCHLAB_ACCOUNT_SIZE));
  return {
    status: decoded.status,
    virtualBase: decoded.virtualBase,
    virtualQuote: decoded.virtualQuote,
    realBase: decoded.realBase,
    realQuote: decoded.realQuote,
    globalConfig: decoded.globalConfig,
    baseMint: decoded.baseMint,
    quoteMint: decoded.quoteMint,
    baseVault: decoded.baseVault,
    quoteVault: decoded.quoteVault,
  };
}

export function encodeRaydiumLaunchlabAccount(input: {
  readonly status?: number;
  readonly virtualBase: bigint;
  readonly virtualQuote: bigint;
  readonly realBase: bigint;
  readonly realQuote: bigint;
  readonly globalConfig: Address;
  readonly baseMint: Address;
  readonly quoteMint: Address;
  readonly baseVault: Address;
  readonly quoteVault: Address;
}): Uint8Array {
  const dummy = address('11111111111111111111111111111111');
  return encodedBytes(
    poolEncoder.encode({
      discriminator: RAYDIUM_LAUNCHLAB_POOL_DISCRIMINATOR,
      epoch: 0n,
      authBump: 255,
      status: input.status ?? LAUNCHLAB_STATUS_FUND,
      baseDecimals: 6,
      quoteDecimals: 9,
      migrateType: 1,
      supply: 1_000_000_000_000_000n,
      totalBaseSell: 800_000_000_000_000n,
      virtualBase: input.virtualBase,
      virtualQuote: input.virtualQuote,
      realBase: input.realBase,
      realQuote: input.realQuote,
      totalQuoteFundRaising: 0n,
      quoteProtocolFee: 0n,
      platformFee: 0n,
      migrateFee: 0n,
      vestingSchedule: {
        totalLockedAmount: 0n,
        cliffPeriod: 0n,
        unlockPeriod: 0n,
        startTime: 0n,
        allocatedShareAmount: 0n,
      },
      globalConfig: input.globalConfig,
      platformConfig: dummy,
      baseMint: input.baseMint,
      quoteMint: input.quoteMint,
      baseVault: input.baseVault,
      quoteVault: input.quoteVault,
      creator: dummy,
      tokenProgramFlag: 0,
      ammCreatorFeeOn: 0,
      platformVestingShare: 0n,
      padding: new Uint8Array(54),
    }),
  );
}

export function encodeRaydiumLaunchlabGlobalConfig(curveType: number): Uint8Array {
  const prefix = encodedBytes(
    globalConfigPrefixEncoder.encode({
      discriminator: RAYDIUM_LAUNCHLAB_GLOBAL_CONFIG_DISCRIMINATOR,
      epoch: 0n,
      curveType,
      index: 0,
    }),
  );
  const data = new Uint8Array(prefix.length + 8 * 8 + 32 * 5 + 16 * 8);
  data.set(prefix, 0);
  return data;
}

export function launchlabCurveReserves(
  account: RaydiumLaunchlabAccount,
  curveType: number,
): { baseAmount: bigint; quoteAmount: bigint } {
  if (curveType === LAUNCHLAB_CURVE_CONSTANT) {
    if (account.virtualBase <= account.realBase) {
      throw new VenueError('zeroReserve', 'LaunchLab constant-product base reserve is exhausted');
    }
    return {
      baseAmount: account.virtualBase - account.realBase,
      quoteAmount: account.virtualQuote + account.realQuote,
    };
  }
  if (curveType === LAUNCHLAB_CURVE_FIXED) {
    if (account.virtualBase <= 0n || account.virtualQuote <= 0n) {
      throw new VenueError(
        'zeroReserve',
        'LaunchLab fixed-price curve parameters must be positive',
      );
    }
    return { baseAmount: account.virtualBase, quoteAmount: account.virtualQuote };
  }
  if (curveType === LAUNCHLAB_CURVE_LINEAR) {
    const slopeX128 = (account.virtualQuote << 64n) | account.virtualBase;
    if (slopeX128 <= 0n || account.realBase <= 0n) {
      throw new VenueError(
        'zeroReserve',
        'LaunchLab linear curve requires a positive slope and sold base',
      );
    }
    return { baseAmount: 1n << 128n, quoteAmount: slopeX128 * account.realBase };
  }
  throw new VenueError('decodeFailed', `Unsupported LaunchLab curve type ${curveType}`);
}

async function readCurveType(
  context: DecodeContext,
  globalConfig: Address,
  pool: Address,
): Promise<number> {
  const account = await context.accounts.getAccountInfo(globalConfig);
  if (!account) {
    throw new VenueError(
      'missingAccount',
      `LaunchLab global config ${globalConfig} was not found`,
      {
        venue: 'raydium-launchlab',
        pool,
      },
    );
  }
  if (account.owner !== RAYDIUM_LAUNCHLAB_PROGRAM_ID) {
    throw new VenueError(
      'decodeFailed',
      'LaunchLab global config owner is not the LaunchLab program',
      {
        venue: 'raydium-launchlab',
        pool,
      },
    );
  }
  const discriminator = readDiscriminator(account.data);
  if (!discriminator) {
    throw new VenueError('truncatedData', 'LaunchLab global config is truncated', {
      venue: 'raydium-launchlab',
      pool,
    });
  }
  if (!bytesEqual(discriminator, RAYDIUM_LAUNCHLAB_GLOBAL_CONFIG_DISCRIMINATOR)) {
    throw new VenueError('wrongDiscriminator', 'LaunchLab global config discriminator mismatch', {
      venue: 'raydium-launchlab',
      pool,
    });
  }
  if (account.data.length < globalConfigPrefixDecoder.fixedSize) {
    throw new VenueError('truncatedData', 'LaunchLab global config is truncated', {
      venue: 'raydium-launchlab',
      pool,
    });
  }
  return globalConfigPrefixDecoder.decode(
    account.data.subarray(0, globalConfigPrefixDecoder.fixedSize),
  ).curveType;
}

async function decode(
  input: PoolAccountInput,
  context: DecodeContext,
): Promise<VenueResult<PoolDecode>> {
  if (input.owner !== RAYDIUM_LAUNCHLAB_PROGRAM_ID) {
    return err(
      new VenueError('unknownOwner', 'Account owner is not Raydium LaunchLab', {
        venue: 'raydium-launchlab',
        pool: input.pool,
      }),
    );
  }
  const decoded = catchDecode('raydium-launchlab', input.pool, () =>
    decodeRaydiumLaunchlabAccount(input.data),
  );
  if (!decoded.ok) return decoded;
  try {
    const complete = decoded.value.status !== LAUNCHLAB_STATUS_FUND;
    const [vaultBase, vaultQuote] = await Promise.all([
      readVaultAmount(context.accounts, decoded.value.baseVault, decoded.value.baseMint),
      readVaultAmount(context.accounts, decoded.value.quoteVault, decoded.value.quoteMint),
    ]);
    let curve = { baseAmount: 1n, quoteAmount: 1n };
    if (!complete) {
      const curveType = await readCurveType(context, decoded.value.globalConfig, input.pool);
      curve = launchlabCurveReserves(decoded.value, curveType);
    }
    return assemblePricedPool({
      venue: 'raydium-launchlab',
      pool: input.pool,
      slot: input.slot,
      mintA: decoded.value.baseMint,
      mintB: decoded.value.quoteMint,
      amountA: vaultBase,
      amountB: vaultQuote,
      priceMintBPerMintA: (baseDecimals, quoteDecimals) =>
        uiPriceFromRawRatio(curve.quoteAmount, curve.baseAmount, baseDecimals, quoteDecimals),
      complete,
      context,
    });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, {
          venue: 'raydium-launchlab',
          pool: input.pool,
        }),
      );
    }
    const message = error instanceof Error ? error.message : 'Raydium LaunchLab decode failed';
    return err(
      new VenueError('decodeFailed', message, { venue: 'raydium-launchlab', pool: input.pool }),
    );
  }
}

export const raydiumLaunchlabAdapter: VenueAdapter = {
  venue: 'raydium-launchlab',
  programId: RAYDIUM_LAUNCHLAB_PROGRAM_ID,
  decode,
};
