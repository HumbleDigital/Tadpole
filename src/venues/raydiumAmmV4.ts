// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Layout source: https://github.com/raydium-io/raydium-amm/blob/master/program/src/state.rs
// Pricing subtracts need_take_pnl from vault balances, matching
// Calculator::calc_total_without_take_pnl_no_orderbook in the same program.

import {
  address,
  getStructDecoder,
  getStructEncoder,
  getU128Decoder,
  getU128Encoder,
  type Address,
} from '@solana/kit';
import { addressDecoder, addressEncoder, u64Decoder, u64Encoder } from './codecs.js';
import { err, VenueError, type VenueResult } from './errors.js';
import { assemblePool, catchDecode } from './assemble.js';
import { readVaultAmount } from './vaults.js';
import type { DecodeContext, PoolAccountInput, PoolDecode, VenueAdapter } from './types.js';

export const RAYDIUM_AMM_V4_PROGRAM_ID = address('675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8');
export const RAYDIUM_AMM_V4_ACCOUNT_SIZE = 752;

const feesDecoder = getStructDecoder([
  ['minSeparateNumerator', u64Decoder],
  ['minSeparateDenominator', u64Decoder],
  ['tradeFeeNumerator', u64Decoder],
  ['tradeFeeDenominator', u64Decoder],
  ['pnlNumerator', u64Decoder],
  ['pnlDenominator', u64Decoder],
  ['swapFeeNumerator', u64Decoder],
  ['swapFeeDenominator', u64Decoder],
]);

const feesEncoder = getStructEncoder([
  ['minSeparateNumerator', u64Encoder],
  ['minSeparateDenominator', u64Encoder],
  ['tradeFeeNumerator', u64Encoder],
  ['tradeFeeDenominator', u64Encoder],
  ['pnlNumerator', u64Encoder],
  ['pnlDenominator', u64Encoder],
  ['swapFeeNumerator', u64Encoder],
  ['swapFeeDenominator', u64Encoder],
]);

const stateDataDecoder = getStructDecoder([
  ['needTakePnlCoin', u64Decoder],
  ['needTakePnlPc', u64Decoder],
  ['totalPnlPc', u64Decoder],
  ['totalPnlCoin', u64Decoder],
  ['poolOpenTime', u64Decoder],
  ['padding0', u64Decoder],
  ['padding1', u64Decoder],
  ['orderbookToInitTime', u64Decoder],
  ['swapCoinInAmount', getU128Decoder()],
  ['swapPcOutAmount', getU128Decoder()],
  ['swapAccPcFee', u64Decoder],
  ['swapPcInAmount', getU128Decoder()],
  ['swapCoinOutAmount', getU128Decoder()],
  ['swapAccCoinFee', u64Decoder],
]);

const stateDataEncoder = getStructEncoder([
  ['needTakePnlCoin', u64Encoder],
  ['needTakePnlPc', u64Encoder],
  ['totalPnlPc', u64Encoder],
  ['totalPnlCoin', u64Encoder],
  ['poolOpenTime', u64Encoder],
  ['padding0', u64Encoder],
  ['padding1', u64Encoder],
  ['orderbookToInitTime', u64Encoder],
  ['swapCoinInAmount', getU128Encoder()],
  ['swapPcOutAmount', getU128Encoder()],
  ['swapAccPcFee', u64Encoder],
  ['swapPcInAmount', getU128Encoder()],
  ['swapCoinOutAmount', getU128Encoder()],
  ['swapAccCoinFee', u64Encoder],
]);

const ammInfoDecoder = getStructDecoder([
  ['status', u64Decoder],
  ['nonce', u64Decoder],
  ['orderNum', u64Decoder],
  ['depth', u64Decoder],
  ['coinDecimals', u64Decoder],
  ['pcDecimals', u64Decoder],
  ['state', u64Decoder],
  ['resetFlag', u64Decoder],
  ['minSize', u64Decoder],
  ['volMaxCutRatio', u64Decoder],
  ['amountWave', u64Decoder],
  ['coinLotSize', u64Decoder],
  ['pcLotSize', u64Decoder],
  ['minPriceMultiplier', u64Decoder],
  ['maxPriceMultiplier', u64Decoder],
  ['sysDecimalValue', u64Decoder],
  ['fees', feesDecoder],
  ['stateData', stateDataDecoder],
  ['coinVault', addressDecoder],
  ['pcVault', addressDecoder],
  ['coinMint', addressDecoder],
  ['pcMint', addressDecoder],
  ['lpMint', addressDecoder],
  ['openOrders', addressDecoder],
  ['market', addressDecoder],
  ['marketProgram', addressDecoder],
  ['targetOrders', addressDecoder],
  ['padding1a', u64Decoder],
  ['padding1b', u64Decoder],
  ['padding1c', u64Decoder],
  ['padding1d', u64Decoder],
  ['padding1e', u64Decoder],
  ['padding1f', u64Decoder],
  ['padding1g', u64Decoder],
  ['padding1h', u64Decoder],
  ['ammOwner', addressDecoder],
  ['lpAmount', u64Decoder],
  ['clientOrderId', u64Decoder],
  ['recentEpoch', u64Decoder],
  ['padding2', u64Decoder],
]);

const ammInfoEncoder = getStructEncoder([
  ['status', u64Encoder],
  ['nonce', u64Encoder],
  ['orderNum', u64Encoder],
  ['depth', u64Encoder],
  ['coinDecimals', u64Encoder],
  ['pcDecimals', u64Encoder],
  ['state', u64Encoder],
  ['resetFlag', u64Encoder],
  ['minSize', u64Encoder],
  ['volMaxCutRatio', u64Encoder],
  ['amountWave', u64Encoder],
  ['coinLotSize', u64Encoder],
  ['pcLotSize', u64Encoder],
  ['minPriceMultiplier', u64Encoder],
  ['maxPriceMultiplier', u64Encoder],
  ['sysDecimalValue', u64Encoder],
  ['fees', feesEncoder],
  ['stateData', stateDataEncoder],
  ['coinVault', addressEncoder],
  ['pcVault', addressEncoder],
  ['coinMint', addressEncoder],
  ['pcMint', addressEncoder],
  ['lpMint', addressEncoder],
  ['openOrders', addressEncoder],
  ['market', addressEncoder],
  ['marketProgram', addressEncoder],
  ['targetOrders', addressEncoder],
  ['padding1a', u64Encoder],
  ['padding1b', u64Encoder],
  ['padding1c', u64Encoder],
  ['padding1d', u64Encoder],
  ['padding1e', u64Encoder],
  ['padding1f', u64Encoder],
  ['padding1g', u64Encoder],
  ['padding1h', u64Encoder],
  ['ammOwner', addressEncoder],
  ['lpAmount', u64Encoder],
  ['clientOrderId', u64Encoder],
  ['recentEpoch', u64Encoder],
  ['padding2', u64Encoder],
]);

export type RaydiumAmmV4Account = {
  readonly coinVault: Address;
  readonly pcVault: Address;
  readonly coinMint: Address;
  readonly pcMint: Address;
  readonly needTakePnlCoin: bigint;
  readonly needTakePnlPc: bigint;
};

export function decodeRaydiumAmmV4Account(data: Uint8Array): RaydiumAmmV4Account {
  if (data.length < RAYDIUM_AMM_V4_ACCOUNT_SIZE) {
    throw new VenueError('truncatedData', 'Raydium AMM v4 account is truncated');
  }
  const decoded = ammInfoDecoder.decode(data.subarray(0, RAYDIUM_AMM_V4_ACCOUNT_SIZE));
  return {
    coinVault: decoded.coinVault,
    pcVault: decoded.pcVault,
    coinMint: decoded.coinMint,
    pcMint: decoded.pcMint,
    needTakePnlCoin: decoded.stateData.needTakePnlCoin,
    needTakePnlPc: decoded.stateData.needTakePnlPc,
  };
}

function zeroFees() {
  return {
    minSeparateNumerator: 0n,
    minSeparateDenominator: 1n,
    tradeFeeNumerator: 0n,
    tradeFeeDenominator: 1n,
    pnlNumerator: 0n,
    pnlDenominator: 1n,
    swapFeeNumerator: 0n,
    swapFeeDenominator: 1n,
  };
}

export function encodeRaydiumAmmV4Account(input: {
  readonly coinVault: Address;
  readonly pcVault: Address;
  readonly coinMint: Address;
  readonly pcMint: Address;
  readonly needTakePnlCoin?: bigint;
  readonly needTakePnlPc?: bigint;
}): Uint8Array {
  const dummy = address('11111111111111111111111111111111');
  const encoded = ammInfoEncoder.encode({
    status: 1n,
    nonce: 0n,
    orderNum: 0n,
    depth: 0n,
    coinDecimals: 0n,
    pcDecimals: 0n,
    state: 0n,
    resetFlag: 0n,
    minSize: 0n,
    volMaxCutRatio: 0n,
    amountWave: 0n,
    coinLotSize: 0n,
    pcLotSize: 0n,
    minPriceMultiplier: 0n,
    maxPriceMultiplier: 0n,
    sysDecimalValue: 0n,
    fees: zeroFees(),
    stateData: {
      needTakePnlCoin: input.needTakePnlCoin ?? 0n,
      needTakePnlPc: input.needTakePnlPc ?? 0n,
      totalPnlPc: 0n,
      totalPnlCoin: 0n,
      poolOpenTime: 0n,
      padding0: 0n,
      padding1: 0n,
      orderbookToInitTime: 0n,
      swapCoinInAmount: 0n,
      swapPcOutAmount: 0n,
      swapAccPcFee: 0n,
      swapPcInAmount: 0n,
      swapCoinOutAmount: 0n,
      swapAccCoinFee: 0n,
    },
    coinVault: input.coinVault,
    pcVault: input.pcVault,
    coinMint: input.coinMint,
    pcMint: input.pcMint,
    lpMint: dummy,
    openOrders: dummy,
    market: dummy,
    marketProgram: dummy,
    targetOrders: dummy,
    padding1a: 0n,
    padding1b: 0n,
    padding1c: 0n,
    padding1d: 0n,
    padding1e: 0n,
    padding1f: 0n,
    padding1g: 0n,
    padding1h: 0n,
    ammOwner: dummy,
    lpAmount: 0n,
    clientOrderId: 0n,
    recentEpoch: 0n,
    padding2: 0n,
  });
  return encoded instanceof Uint8Array ? encoded : Uint8Array.from(encoded);
}

async function decode(
  input: PoolAccountInput,
  context: DecodeContext,
): Promise<VenueResult<PoolDecode>> {
  if (input.owner !== RAYDIUM_AMM_V4_PROGRAM_ID) {
    return err(
      new VenueError('unknownOwner', 'Account owner is not Raydium AMM v4', {
        venue: 'raydium-amm-v4',
        pool: input.pool,
      }),
    );
  }
  const decoded = catchDecode('raydium-amm-v4', input.pool, () =>
    decodeRaydiumAmmV4Account(input.data),
  );
  if (!decoded.ok) return decoded;
  try {
    const [coinVault, pcVault] = await Promise.all([
      readVaultAmount(context.accounts, decoded.value.coinVault, decoded.value.coinMint),
      readVaultAmount(context.accounts, decoded.value.pcVault, decoded.value.pcMint),
    ]);
    if (coinVault < decoded.value.needTakePnlCoin || pcVault < decoded.value.needTakePnlPc) {
      return err(
        new VenueError('decodeFailed', 'Raydium AMM v4 vault balance is below pending PnL', {
          venue: 'raydium-amm-v4',
          pool: input.pool,
        }),
      );
    }
    return assemblePool({
      venue: 'raydium-amm-v4',
      pool: input.pool,
      slot: input.slot,
      mintA: decoded.value.coinMint,
      mintB: decoded.value.pcMint,
      amountA: coinVault - decoded.value.needTakePnlCoin,
      amountB: pcVault - decoded.value.needTakePnlPc,
      complete: false,
      context,
    });
  } catch (error) {
    if (error instanceof VenueError) {
      return err(
        new VenueError(error.code, error.message, { venue: 'raydium-amm-v4', pool: input.pool }),
      );
    }
    const message = error instanceof Error ? error.message : 'Raydium AMM v4 decode failed';
    return err(
      new VenueError('decodeFailed', message, { venue: 'raydium-amm-v4', pool: input.pool }),
    );
  }
}

export const raydiumAmmV4Adapter: VenueAdapter = {
  venue: 'raydium-amm-v4',
  programId: RAYDIUM_AMM_V4_PROGRAM_ID,
  decode,
};
