// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import type { VenueId } from '../types.js';
import { decodeMeteoraCurveAccount, METEORA_CURVE_PROGRAM_ID } from './meteoraCurve.js';
import { decodeMeteoraDammV2Account, METEORA_DAMM_V2_PROGRAM_ID } from './meteoraDammV2.js';
import { decodeMeteoraDlmmAccount, METEORA_DLMM_PROGRAM_ID } from './meteoraDlmm.js';
import { decodePumpAmmAccount, PUMP_AMM_PROGRAM_ID } from './pumpAmm.js';
import { PUMPFUN_PROGRAM_ID } from './pumpfun.js';
import { decodeRaydiumAmmV4Account, RAYDIUM_AMM_V4_PROGRAM_ID } from './raydiumAmmV4.js';
import { decodeRaydiumClmmAccount, RAYDIUM_CLMM_PROGRAM_ID } from './raydiumClmm.js';
import { decodeRaydiumCpmmAccount, RAYDIUM_CPMM_PROGRAM_ID } from './raydiumCpmm.js';
import { decodeRaydiumLaunchlabAccount, RAYDIUM_LAUNCHLAB_PROGRAM_ID } from './raydiumLaunchlab.js';

export type RelatedPoolAccounts = {
  readonly venue: VenueId;
  readonly accounts: readonly Address[];
};

export function relatedPoolAccounts(owner: Address, data: Uint8Array): RelatedPoolAccounts {
  if (owner === RAYDIUM_CPMM_PROGRAM_ID) {
    const decoded = decodeRaydiumCpmmAccount(data);
    return { venue: 'raydium-cpmm', accounts: [decoded.token0Vault, decoded.token1Vault] };
  }
  if (owner === RAYDIUM_AMM_V4_PROGRAM_ID) {
    const decoded = decodeRaydiumAmmV4Account(data);
    return { venue: 'raydium-amm-v4', accounts: [decoded.coinVault, decoded.pcVault] };
  }
  if (owner === RAYDIUM_CLMM_PROGRAM_ID) {
    const decoded = decodeRaydiumClmmAccount(data);
    return { venue: 'raydium-clmm', accounts: [decoded.tokenVault0, decoded.tokenVault1] };
  }
  if (owner === RAYDIUM_LAUNCHLAB_PROGRAM_ID) {
    const decoded = decodeRaydiumLaunchlabAccount(data);
    return {
      venue: 'raydium-launchlab',
      accounts: [decoded.baseVault, decoded.quoteVault, decoded.globalConfig],
    };
  }
  if (owner === METEORA_DLMM_PROGRAM_ID) {
    const decoded = decodeMeteoraDlmmAccount(data);
    return { venue: 'meteora-dlmm', accounts: [decoded.reserveX, decoded.reserveY] };
  }
  if (owner === METEORA_DAMM_V2_PROGRAM_ID) {
    const decoded = decodeMeteoraDammV2Account(data);
    return { venue: 'meteora-dyn-v2', accounts: [decoded.tokenAVault, decoded.tokenBVault] };
  }
  if (owner === METEORA_CURVE_PROGRAM_ID) {
    const decoded = decodeMeteoraCurveAccount(data);
    return {
      venue: 'meteora-curve',
      accounts: [decoded.baseVault, decoded.quoteVault, decoded.config],
    };
  }
  if (owner === PUMP_AMM_PROGRAM_ID) {
    const decoded = decodePumpAmmAccount(data);
    return {
      venue: 'pump-amm',
      accounts: [decoded.poolBaseTokenAccount, decoded.poolQuoteTokenAccount],
    };
  }
  if (owner === PUMPFUN_PROGRAM_ID) {
    return { venue: 'pumpfun', accounts: [] };
  }
  throw new Error(`No venue adapter for owner ${owner}`);
}

export function migrationDestination(venue: VenueId): VenueId {
  if (venue === 'pumpfun') return 'pump-amm';
  if (venue === 'raydium-launchlab') return 'raydium-cpmm';
  if (venue === 'meteora-curve') return 'meteora-dyn-v2';
  return venue;
}
