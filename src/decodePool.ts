// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { address, isAddress, type Address } from '@solana/kit';
import type { ReadOnlyRpc } from './rpc/client.js';
import { createMintDecimalsCache } from './venues/mintCache.js';
import { relatedPoolAccounts } from './venues/related.js';
import type { VenueRegistry } from './venues/registry.js';
import { VenueError } from './venues/errors.js';
import type { OrientationConfig, PoolDecode } from './venues/types.js';
import type { VenueId } from './types.js';

export type DecodeJson = {
  readonly version: 1;
  readonly venue: VenueId;
  readonly pool: Address;
  readonly owner: Address;
  readonly slot: number | null;
  readonly baseMint: Address;
  readonly quoteMint: Address;
  readonly baseReserve: string;
  readonly quoteReserve: string;
  readonly baseDecimals: number;
  readonly quoteDecimals: number;
  readonly priceQuotePerBase: number | null;
  readonly complete: boolean;
};

export type InspectJson = {
  readonly version: 1;
  readonly account: Address | null;
  readonly owner: Address;
  readonly slot: number | null;
  readonly lamports: string;
  readonly executable: boolean;
  readonly dataLength: number;
  readonly decode: DecodeJson | null;
};

export type AccountBytes = {
  readonly owner: Address;
  readonly data: Uint8Array;
  readonly slot: number | null;
  readonly lamports: bigint;
  readonly executable: boolean;
};

export function parseBase64(data: string): Uint8Array {
  try {
    return Uint8Array.from(Buffer.from(data, 'base64'));
  } catch {
    throw new VenueError('decodeFailed', 'Account data is not valid base64');
  }
}

export function requireAddress(value: string, label: string): Address {
  if (!isAddress(value)) {
    throw new VenueError('decodeFailed', `Invalid ${label}: ${value}`);
  }
  return address(value);
}

function rpcReader(rpc: ReadOnlyRpc) {
  return {
    getAccountInfo: (account: Address) => rpc.getAccountInfo(account),
  };
}

export async function decodePoolAccount(input: {
  readonly rpc: ReadOnlyRpc;
  readonly registry: VenueRegistry;
  readonly pool: Address;
  readonly owner: Address;
  readonly data: Uint8Array;
  readonly slot: number | null;
  readonly orientation?: OrientationConfig;
}): Promise<{ decode: PoolDecode; json: DecodeJson }> {
  try {
    relatedPoolAccounts(input.owner, input.data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'pool account could not be decoded';
    throw new VenueError('decodeFailed', message, { pool: input.pool });
  }
  const accounts = rpcReader(input.rpc);
  const decoded = await input.registry.decode(
    {
      pool: input.pool,
      owner: input.owner,
      data: input.data,
      slot: BigInt(input.slot ?? 0),
    },
    {
      accounts,
      mints: createMintDecimalsCache(accounts),
      ...(input.orientation ? { orientation: input.orientation } : {}),
    },
  );
  if (!decoded.ok) {
    throw decoded.error;
  }
  const state = decoded.value.state;
  return {
    decode: decoded.value,
    json: {
      version: 1,
      venue: state.venue,
      pool: input.pool,
      owner: input.owner,
      slot: input.slot,
      baseMint: state.baseMint,
      quoteMint: state.quoteMint,
      baseReserve: state.reserves.baseAmount.toString(),
      quoteReserve: state.reserves.quoteAmount.toString(),
      baseDecimals: state.reserves.baseDecimals,
      quoteDecimals: state.reserves.quoteDecimals,
      priceQuotePerBase: decoded.value.priceQuotePerBase,
      complete: decoded.value.complete,
    },
  };
}

export async function loadAccountBytes(input: {
  readonly rpc: ReadOnlyRpc | undefined;
  readonly address: Address | undefined;
  readonly data: string | undefined;
  readonly owner: string | undefined;
}): Promise<AccountBytes> {
  if (input.data && input.owner) {
    return {
      owner: requireAddress(input.owner, 'owner'),
      data: parseBase64(input.data),
      slot: null,
      lamports: 0n,
      executable: false,
    };
  }
  if (!input.address) {
    throw new VenueError('decodeFailed', 'Account address is required');
  }
  if (!input.rpc) {
    throw new VenueError('decodeFailed', 'RPC client is required to fetch an account');
  }
  const info = await input.rpc.getAccountInfo(input.address);
  if (!info) {
    throw new VenueError('missingAccount', `Account ${input.address} was not found`);
  }
  return {
    owner: info.owner,
    data: info.data,
    slot: Number(info.slot),
    lamports: info.lamports,
    executable: info.executable,
  };
}
