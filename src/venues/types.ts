// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import type { AccountInfoResult } from '../rpc/client.js';
import type { PoolState, VenueId } from '../types.js';
import type { VenueResult } from './errors.js';

export type OrientationConfig = {
  readonly baseMint?: Address;
  readonly quoteMint?: Address;
};

export type AccountReader = {
  getAccountInfo(account: Address): Promise<AccountInfoResult | null>;
};

export type MintDecimalsReader = {
  getDecimals(mint: Address): Promise<number>;
};

export type DecodeContext = {
  readonly accounts: AccountReader;
  readonly mints: MintDecimalsReader;
  readonly orientation?: OrientationConfig;
};

export type PoolAccountInput = {
  readonly pool: Address;
  readonly owner: Address;
  readonly data: Uint8Array;
  readonly slot: bigint;
};

export type PoolDecode = {
  readonly state: PoolState;
  readonly complete: boolean;
  readonly priceQuotePerBase: number | null;
};

export type VenueAdapter = {
  readonly venue: VenueId;
  readonly programId: Address;
  decode(input: PoolAccountInput, context: DecodeContext): Promise<VenueResult<PoolDecode>>;
};
