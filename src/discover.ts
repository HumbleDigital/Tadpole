// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { isAddress } from '@solana/kit';
import { CliUsageError } from './cliErrors.js';
import { redactText } from './redact.js';

export class DiscoverError extends Error {
  override readonly name = 'DiscoverError';

  constructor(message: string) {
    super(redactText(message));
  }
}

export type DiscoverPool = {
  readonly pool: string;
  readonly market: string;
  readonly quoteMint: string;
};

export type DiscoverResult = {
  readonly version: 1;
  readonly mint: string;
  readonly pools: readonly DiscoverPool[];
};

export type DiscoverClient = {
  getTokenInfo(mint: string): Promise<{
    pools?: ReadonlyArray<{
      poolId?: string;
      market?: string;
      quoteToken?: string;
    }>;
  }>;
};

export function requireDiscoverKey(env: NodeJS.Dict<string>): string {
  const key = env.SOLANATRACKER_DATA_API_KEY?.trim();
  if (!key) {
    throw new CliUsageError(
      'discover requires SOLANATRACKER_DATA_API_KEY. Set the environment variable and retry.',
    );
  }
  return key;
}

export async function createDiscoverClient(apiKey: string): Promise<DiscoverClient> {
  const mod = await import('@solana-tracker/data-api');
  return new mod.Client({ apiKey });
}

export async function discoverPools(mint: string, client: DiscoverClient): Promise<DiscoverResult> {
  if (!isAddress(mint)) {
    throw new CliUsageError(`Invalid mint: ${mint}`);
  }
  let info: Awaited<ReturnType<DiscoverClient['getTokenInfo']>>;
  try {
    info = await client.getTokenInfo(mint);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SolanaTracker request failed';
    throw new DiscoverError(message);
  }
  const pools = (info.pools ?? [])
    .filter((pool) => typeof pool.poolId === 'string' && pool.poolId.length > 0)
    .map((pool) => ({
      pool: pool.poolId as string,
      market: pool.market ?? 'unknown',
      quoteMint: pool.quoteToken ?? '',
    }));
  return { version: 1, mint, pools };
}
