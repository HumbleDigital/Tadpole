// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { formatTickText, resolveOutputFormat } from './cliFormat.js';
import type { PoolTick } from './types.js';
import { BASE_MINT, POOL, QUOTE_MINT } from './venues/testkit.js';

const tick: PoolTick = {
  version: 1,
  tsMs: 1,
  slot: 10,
  venue: 'raydium-cpmm',
  pool: POOL,
  baseMint: BASE_MINT,
  quoteMint: QUOTE_MINT,
  priceQuotePerBase: 2,
  baseReserve: 2_000_000n,
  quoteReserve: 4_000_000_000n,
  baseDecimals: 6,
  quoteDecimals: 9,
  baseReserveUi: 2,
  quoteReserveUi: 4,
  stalenessMs: 0,
  health: 'fresh',
  reserveChange: null,
  quoteReserveChangeWindowMs: 60_000,
  quoteReserveChangeNet: null,
  quoteReserveChangeAbs: null,
  priceImpactCp: 0.01,
};

describe('resolveOutputFormat', () => {
  it('uses TTY detection only when the format is auto', () => {
    expect(resolveOutputFormat('auto', true)).toBe('text');
    expect(resolveOutputFormat('auto', false)).toBe('ndjson');
    expect(resolveOutputFormat('text', false)).toBe('text');
    expect(resolveOutputFormat('ndjson', true)).toBe('ndjson');
  });
});

describe('formatTickText', () => {
  it('includes the contract tick fields', () => {
    const line = formatTickText(tick);
    expect(line).toContain(`pool=${POOL}`);
    expect(line).toContain('venue=raydium-cpmm');
    expect(line).toContain('priceQuotePerBase=2');
    expect(line).toContain('health=fresh');
    expect(line).toContain('priceImpactCp=0.01');
  });
});
