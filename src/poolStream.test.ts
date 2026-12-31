// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { address } from '@solana/kit';
import { describe, expect, it } from 'vitest';
import { formatPipelineOutput } from './cliFormat.js';
import { createPoolStream, type PoolStreamEvent } from './poolStream.js';
import { createReadOnlyRpc } from './rpc/client.js';
import { createFakeClock, createFakeNetwork, testConfig } from './streamTestkit.js';
import { createSubscriptionHub } from './subscriptions.js';
import { encodePumpfunAccount, PUMPFUN_PROGRAM_ID } from './venues/pumpfun.js';
import { encodeRaydiumCpmmAccount, RAYDIUM_CPMM_PROGRAM_ID } from './venues/raydiumCpmm.js';
import { createVenueRegistry } from './venues/registry.js';
import {
  BASE_MINT,
  BASE_VAULT,
  mintEntry,
  POOL,
  QUOTE_MINT,
  QUOTE_VAULT,
  USDC,
  vaultEntry,
} from './venues/testkit.js';
import { TOKEN_PROGRAM_ID } from './venues/spl.js';

const POOL_B = address('4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi');
const BASE_VAULT_B = address('6s1xP3hpbAfFoNtUNF8mfHsjr2Bd97JxFJRWLbL6aHuX');
const QUOTE_VAULT_B = address('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB');
const PUMP_POOL = address('5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1');

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 50; i += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  for (let i = 0; i < 50; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('timed out waiting for condition');
}

function cpmmPool(
  vault0: typeof BASE_VAULT | typeof BASE_VAULT_B = BASE_VAULT,
  vault1: typeof QUOTE_VAULT | typeof QUOTE_VAULT_B = QUOTE_VAULT,
) {
  return encodeRaydiumCpmmAccount({
    token0Vault: vault0,
    token1Vault: vault1,
    token0Mint: BASE_MINT,
    token1Mint: QUOTE_MINT,
  });
}

function seedCpmm(
  network: ReturnType<typeof createFakeNetwork>,
  pool: typeof POOL | typeof POOL_B = POOL,
  vault0: typeof BASE_VAULT | typeof BASE_VAULT_B = BASE_VAULT,
  vault1: typeof QUOTE_VAULT | typeof QUOTE_VAULT_B = QUOTE_VAULT,
  baseAmount = 2_000_000n,
  quoteAmount = 4_000_000_000n,
  includeMints = true,
) {
  network.setAccount(pool, { owner: RAYDIUM_CPMM_PROGRAM_ID, data: cpmmPool(vault0, vault1) });
  const base = vaultEntry(vault0, BASE_MINT, baseAmount);
  const quote = vaultEntry(vault1, QUOTE_MINT, quoteAmount);
  network.setAccount(vault0, { owner: TOKEN_PROGRAM_ID, data: base.data });
  network.setAccount(vault1, { owner: TOKEN_PROGRAM_ID, data: quote.data });
  if (includeMints) {
    const baseMint = mintEntry(BASE_MINT, 6);
    const quoteMint = mintEntry(QUOTE_MINT, 9);
    network.setAccount(BASE_MINT, { owner: TOKEN_PROGRAM_ID, data: baseMint.data });
    network.setAccount(QUOTE_MINT, { owner: TOKEN_PROGRAM_ID, data: quoteMint.data });
  }
}

function setup(
  options: { fallback?: boolean; failoverAfter?: number; baseMint?: typeof BASE_MINT } = {},
) {
  const clock = createFakeClock();
  const network = createFakeNetwork();
  const config = testConfig({
    ...(options.fallback !== undefined ? { fallback: options.fallback } : {}),
    ...(options.failoverAfter !== undefined ? { failoverAfter: options.failoverAfter } : {}),
    ...(options.baseMint ? { baseMint: options.baseMint } : {}),
  });
  const rpc = createReadOnlyRpc(config, {
    clock,
    createHttpTransport: (url) => network.createHttpTransport(url),
    createSubscriptionTransport: (url) => network.createSubscriptionTransport(url),
  });
  const hub = createSubscriptionHub({
    rpc,
    clock,
    reconnect: config.reconnect,
    subscriptionLimit: config.subscriptionLimit,
    pingIntervalMs: 1_000,
    pingTimeoutMs: 200,
    slotSilenceMs: 2_000,
  });
  const stream = createPoolStream({
    rpc,
    hub,
    registry: createVenueRegistry(),
    config,
    clock,
  });
  const events: PoolStreamEvent[] = [];
  stream.onEvent((event) => {
    events.push(event);
  });
  return { clock, network, rpc, hub, stream, events, config };
}

describe('createPoolStream', () => {
  it('emits a consistent snapshot before live updates resume after reconnect', async () => {
    const ctx = setup();
    seedCpmm(ctx.network);
    await ctx.stream.watch([POOL]);
    await waitFor(() => ctx.events.some((event) => event.type === 'snapshot'));
    const before = ctx.events.filter((event) => event.type === 'snapshot').length;
    ctx.network.closeSockets();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await ctx.clock.advance(10);
    await ctx.hub.whenReady();
    await waitFor(() => ctx.events.filter((event) => event.type === 'snapshot').length > before);
    const snapshots = ctx.events.filter((event) => event.type === 'snapshot');
    expect(snapshots.length).toBeGreaterThan(before);
    expect(ctx.events.some((event) => event.type === 'gap')).toBe(true);
    ctx.network.setAccount(BASE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n).data,
    });
    ctx.network.setAccount(QUOTE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(QUOTE_VAULT, QUOTE_MINT, 4_000_000_000n).data,
    });
    ctx.network.slot = 20;
    ctx.network.emitAccount(POOL, 20);
    ctx.network.emitAccount(BASE_VAULT, 20);
    ctx.network.emitAccount(QUOTE_VAULT, 20);
    await waitFor(() =>
      ctx.events.some((event) => event.type === 'snapshot' && event.decode.priceQuotePerBase === 4),
    );
    ctx.stream.close();
    ctx.hub.close();
    ctx.rpc.close();
  });

  it('applies buffered updates newer than the snapshot slot and drops older ones', async () => {
    const ctx = setup();
    seedCpmm(ctx.network);
    const originalGetMultiple = ctx.rpc.getMultipleAccounts.bind(ctx.rpc);
    let raced = false;
    ctx.rpc.getMultipleAccounts = async (accounts, options) => {
      if (!raced) {
        raced = true;
        ctx.network.emitAccount(BASE_VAULT, 9);
        ctx.network.emitAccount(QUOTE_VAULT, 9);
      }
      const snapshot = await originalGetMultiple(accounts, options);
      if (raced && ctx.network.slot < 12) {
        ctx.network.setAccount(BASE_VAULT, {
          owner: TOKEN_PROGRAM_ID,
          data: vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n).data,
        });
        ctx.network.setAccount(QUOTE_VAULT, {
          owner: TOKEN_PROGRAM_ID,
          data: vaultEntry(QUOTE_VAULT, QUOTE_MINT, 4_000_000_000n).data,
        });
        ctx.network.emitAccount(BASE_VAULT, 12);
        ctx.network.emitAccount(QUOTE_VAULT, 12);
        ctx.network.emitAccount(POOL, 12);
        await new Promise((resolve) => setImmediate(resolve));
      }
      return snapshot;
    };
    await ctx.stream.watch([POOL]);
    await waitFor(() => ctx.events.some((event) => event.type === 'snapshot'));
    const snapshots = ctx.events.filter((event) => event.type === 'snapshot');
    const last = snapshots[snapshots.length - 1];
    expect(last?.type).toBe('snapshot');
    if (last?.type === 'snapshot') {
      expect(last.decode.priceQuotePerBase).toBe(4);
      expect(last.slot).toBeGreaterThanOrEqual(12);
    }
    ctx.stream.close();
    ctx.hub.close();
    ctx.rpc.close();
  });

  it('drops out-of-order updates', async () => {
    const ctx = setup();
    seedCpmm(ctx.network);
    await ctx.stream.watch([POOL]);
    await waitFor(() => ctx.events.some((event) => event.type === 'snapshot'));
    ctx.network.slot = 15;
    ctx.network.setAccount(BASE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n).data,
    });
    ctx.network.setAccount(QUOTE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(QUOTE_VAULT, QUOTE_MINT, 4_000_000_000n).data,
    });
    ctx.network.emitAccount(POOL, 15);
    ctx.network.emitAccount(BASE_VAULT, 15);
    ctx.network.emitAccount(QUOTE_VAULT, 15);
    await waitFor(() =>
      ctx.events.some((event) => event.type === 'snapshot' && event.decode.priceQuotePerBase === 4),
    );
    const count = ctx.events.filter((event) => event.type === 'snapshot').length;
    ctx.network.emitAccount(BASE_VAULT, 11, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(BASE_VAULT, BASE_MINT, 500_000n).data,
    });
    await new Promise((resolve) => setImmediate(resolve));
    const later = ctx.events.filter((event) => event.type === 'snapshot');
    expect(later).toHaveLength(count);
    const last = later[later.length - 1];
    if (last?.type === 'snapshot') {
      expect(last.decode.priceQuotePerBase).toBe(4);
    }
    ctx.stream.close();
    ctx.hub.close();
    ctx.rpc.close();
  });

  it('never prices a one-sided vault update from mixed slots', async () => {
    const ctx = setup();
    seedCpmm(ctx.network);
    await ctx.stream.watch([POOL]);
    await waitFor(() => ctx.events.some((event) => event.type === 'snapshot'));
    const first = ctx.events.find((event) => event.type === 'snapshot');
    expect(first?.type === 'snapshot' && first.decode.priceQuotePerBase).toBe(2);
    ctx.network.setAccount(BASE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n).data,
    });
    ctx.network.emitAccount(BASE_VAULT, 18);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(
      ctx.events.some(
        (event) =>
          event.type === 'snapshot' &&
          event.decode.state.reserves.baseAmount === 1_000_000n &&
          event.slot === 18,
      ),
    ).toBe(false);
    await ctx.clock.advance(ctx.config.settleMs);
    await waitFor(() =>
      ctx.events.some((event) => event.type === 'snapshot' && event.decode.priceQuotePerBase === 4),
    );
    const mixed = ctx.events.filter(
      (event) =>
        event.type === 'snapshot' &&
        event.decode.state.reserves.baseAmount === 1_000_000n &&
        event.decode.state.reserves.quoteAmount === 4_000_000_000n &&
        event.slot === 18,
    );
    expect(mixed.length).toBeGreaterThan(0);
    const torn = ctx.events.filter(
      (event) =>
        event.type === 'snapshot' &&
        event.decode.state.reserves.baseAmount === 1_000_000n &&
        event.decode.state.reserves.quoteAmount !== 4_000_000_000n,
    );
    expect(torn).toHaveLength(0);
    ctx.stream.close();
    ctx.hub.close();
    ctx.rpc.close();
  });

  it('moves reads and streams to the fallback and emits providerSwitch', async () => {
    const ctx = setup({ failoverAfter: 2, fallback: true });
    seedCpmm(ctx.network);
    ctx.network.failPrimaryHttp = true;
    await expect(ctx.rpc.getAccountInfo(POOL)).resolves.toBeTruthy();
    expect(ctx.rpc.currentProvider()).toBe('fallback');
    await ctx.stream.watch([POOL]);
    await waitFor(() => ctx.events.some((event) => event.type === 'snapshot'));
    const switched = ctx.events.find((event) => event.type === 'providerSwitch');
    expect(switched).toMatchObject({
      type: 'providerSwitch',
      version: 1,
      pool: null,
      venue: null,
      slot: null,
      from: 'primary',
      to: 'fallback',
    });
    expect(ctx.network.subscriptionConnects.some((url) => url.includes('fallback'))).toBe(true);
    expect(ctx.network.httpCalls.some((call) => call.url.includes('fallback'))).toBe(true);
    ctx.stream.close();
    ctx.hub.close();
    ctx.rpc.close();
  });

  it('keeps watching other pools when one pool account is missing', async () => {
    const ctx = setup();
    seedCpmm(ctx.network);
    seedCpmm(ctx.network, POOL_B, BASE_VAULT_B, QUOTE_VAULT_B);
    ctx.network.accounts.delete(POOL_B);
    await ctx.stream.watch([POOL_B, POOL]);
    await waitFor(() =>
      ctx.events.some(
        (event) =>
          event.type === 'error' && event.pool === POOL_B && event.reason === 'accountClosed',
      ),
    );
    await waitFor(() =>
      ctx.events.some((event) => event.type === 'snapshot' && event.pool === POOL),
    );
    expect(ctx.events.some((event) => event.type === 'snapshot' && event.pool === POOL_B)).toBe(
      false,
    );
    expect(ctx.events.some((event) => event.type === 'closed' && event.pool === POOL_B)).toBe(true);
    ctx.stream.close();
    ctx.hub.close();
    ctx.rpc.close();
  });

  it('emits decimalsUnavailable and no snapshot when mint decimals cannot be resolved', async () => {
    const ctx = setup();
    seedCpmm(ctx.network, POOL, BASE_VAULT, QUOTE_VAULT, 2_000_000n, 4_000_000_000n, false);
    ctx.network.setAccount(POOL_B, {
      owner: RAYDIUM_CPMM_PROGRAM_ID,
      data: encodeRaydiumCpmmAccount({
        token0Vault: BASE_VAULT_B,
        token1Vault: QUOTE_VAULT_B,
        token0Mint: USDC,
        token1Mint: QUOTE_MINT,
      }),
    });
    ctx.network.setAccount(BASE_VAULT_B, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(BASE_VAULT_B, USDC, 2_000_000n).data,
    });
    ctx.network.setAccount(QUOTE_VAULT_B, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(QUOTE_VAULT_B, QUOTE_MINT, 4_000_000_000n).data,
    });
    ctx.network.setAccount(USDC, { owner: TOKEN_PROGRAM_ID, data: mintEntry(USDC, 6).data });
    ctx.network.setAccount(QUOTE_MINT, {
      owner: TOKEN_PROGRAM_ID,
      data: mintEntry(QUOTE_MINT, 9).data,
    });
    await ctx.stream.watch([POOL, POOL_B]);
    await waitFor(() => ctx.events.some((event) => event.type === 'error' && event.pool === POOL));
    await waitFor(() =>
      ctx.events.some((event) => event.type === 'snapshot' && event.pool === POOL_B),
    );
    const error = ctx.events.find((event) => event.type === 'error' && event.pool === POOL);
    expect(error).toMatchObject({
      type: 'error',
      reason: 'decimalsUnavailable',
    });
    expect(error && 'message' in error && error.message.length > 0).toBe(true);
    expect(ctx.events.some((event) => event.type === 'snapshot' && event.pool === POOL)).toBe(
      false,
    );
    ctx.stream.close();
    ctx.hub.close();
    ctx.rpc.close();
  });

  it('emits migrated and stops pricing a completed launch curve', async () => {
    const ctx = setup({ baseMint: BASE_MINT });
    const mint = mintEntry(BASE_MINT, 6);
    const quote = mintEntry(QUOTE_MINT, 9);
    ctx.network.setAccount(BASE_MINT, { owner: TOKEN_PROGRAM_ID, data: mint.data });
    ctx.network.setAccount(QUOTE_MINT, { owner: TOKEN_PROGRAM_ID, data: quote.data });
    ctx.network.setAccount(PUMP_POOL, {
      owner: PUMPFUN_PROGRAM_ID,
      data: encodePumpfunAccount({
        virtualTokenReserves: 2_000_000n,
        virtualQuoteReserves: 4_000_000_000n,
        complete: true,
      }),
    });
    await ctx.stream.watch([PUMP_POOL]);
    await waitFor(() => ctx.events.some((event) => event.type === 'migrated'));
    expect(ctx.events.some((event) => event.type === 'snapshot')).toBe(false);
    ctx.stream.close();
    ctx.hub.close();
    ctx.rpc.close();
  });

  it('closes watches and leaves no hub timers', async () => {
    const ctx = setup();
    seedCpmm(ctx.network);
    await ctx.stream.watch([POOL]);
    await waitFor(() => ctx.events.some((event) => event.type === 'snapshot'));
    ctx.network.emitAccount(BASE_VAULT, 19);
    await new Promise((resolve) => setImmediate(resolve));
    ctx.stream.close();
    ctx.hub.close();
    ctx.rpc.close();
    expect(ctx.hub.pendingTimerCount()).toBe(0);
    expect(ctx.clock.pendingTimerCount()).toBe(0);
  });

  it('emits stdout-shaped closed and providerSwitch events', async () => {
    const closedCtx = setup();
    seedCpmm(closedCtx.network, POOL_B, BASE_VAULT_B, QUOTE_VAULT_B);
    closedCtx.network.accounts.delete(POOL_B);
    await closedCtx.stream.watch([POOL_B]);
    await waitFor(() => closedCtx.events.some((event) => event.type === 'closed'));
    const closed = closedCtx.events.find((event) => event.type === 'closed');
    closedCtx.stream.close();
    closedCtx.hub.close();
    closedCtx.rpc.close();

    const switchCtx = setup({ failoverAfter: 2, fallback: true });
    seedCpmm(switchCtx.network);
    switchCtx.network.failPrimaryHttp = true;
    await expect(switchCtx.rpc.getAccountInfo(POOL)).resolves.toBeTruthy();
    await switchCtx.stream.watch([POOL]);
    await waitFor(() => switchCtx.events.some((event) => event.type === 'providerSwitch'));
    const switched = switchCtx.events.find((event) => event.type === 'providerSwitch');
    switchCtx.stream.close();
    switchCtx.hub.close();
    switchCtx.rpc.close();

    expect(closed).toEqual({
      type: 'closed',
      version: 1,
      pool: POOL_B,
      venue: null,
      slot: null,
      tsMs: 1000,
      reason: 'pool account is missing',
    });
    expect(switched).toEqual({
      type: 'providerSwitch',
      version: 1,
      pool: null,
      venue: null,
      slot: null,
      tsMs: 1000,
      from: 'primary',
      to: 'fallback',
      reason: 'primary down',
    });
    expect(formatPipelineOutput(closed!, 'ndjson').trim()).toBe(
      '{"type":"closed","version":1,"pool":"4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi","venue":null,"slot":null,"tsMs":1000,"reason":"pool account is missing"}',
    );
    expect(formatPipelineOutput(switched!, 'ndjson').trim()).toBe(
      '{"type":"providerSwitch","version":1,"pool":null,"venue":null,"slot":null,"tsMs":1000,"from":"primary","to":"fallback","reason":"primary down"}',
    );
  });
});
