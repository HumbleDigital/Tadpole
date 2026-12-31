// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { address, type Address } from '@solana/kit';
import { describe, expect, it } from 'vitest';
import { serializeJson, STALE_AFTER_MS } from './metrics.js';
import { createPoolPipeline, type PoolPipelineOutput } from './poolPipeline.js';
import { createPoolStream, type PoolStream, type PoolStreamEvent } from './poolStream.js';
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
  vaultEntry,
} from './venues/testkit.js';
import { TOKEN_PROGRAM_ID } from './venues/spl.js';
import type { PoolSnapshotEvent, PoolTick } from './types.js';

const POOL_B = address('4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi');
const PUMP_POOL = address('5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1');

function isTick(event: PoolPipelineOutput): event is PoolTick {
  return !('type' in event);
}

function snapshot(overrides: {
  pool?: Address;
  slot?: number;
  tsMs?: number;
  priceQuotePerBase?: number | null;
  venue?: PoolSnapshotEvent['venue'];
}): PoolSnapshotEvent {
  const pool = overrides.pool ?? POOL;
  const venue = overrides.venue ?? 'raydium-cpmm';
  return {
    type: 'snapshot',
    version: 1,
    pool,
    venue,
    slot: overrides.slot ?? 10,
    tsMs: overrides.tsMs ?? 1_000,
    decode: {
      complete: false,
      priceQuotePerBase: overrides.priceQuotePerBase ?? 2,
      state: {
        venue,
        pool,
        baseMint: BASE_MINT,
        quoteMint: QUOTE_MINT,
        slot: BigInt(overrides.slot ?? 10),
        reserves: {
          baseAmount: 2_000_000n,
          quoteAmount: 4_000_000_000n,
          baseDecimals: 6,
          quoteDecimals: 9,
        },
      },
    },
  };
}

function createFakeStream(): PoolStream & { emit(event: PoolStreamEvent): void } {
  const listeners = new Set<(event: PoolStreamEvent) => void>();
  return {
    async watch() {
      return;
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      listeners.clear();
    },
    emit(event) {
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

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

function seedCpmm(network: ReturnType<typeof createFakeNetwork>) {
  const pool = POOL;
  const vault0 = BASE_VAULT;
  const vault1 = QUOTE_VAULT;
  network.setAccount(pool, {
    owner: RAYDIUM_CPMM_PROGRAM_ID,
    data: encodeRaydiumCpmmAccount({
      token0Vault: vault0,
      token1Vault: vault1,
      token0Mint: BASE_MINT,
      token1Mint: QUOTE_MINT,
    }),
  });
  network.setAccount(vault0, {
    owner: TOKEN_PROGRAM_ID,
    data: vaultEntry(vault0, BASE_MINT, 2_000_000n).data,
  });
  network.setAccount(vault1, {
    owner: TOKEN_PROGRAM_ID,
    data: vaultEntry(vault1, QUOTE_MINT, 4_000_000_000n).data,
  });
  network.setAccount(BASE_MINT, { owner: TOKEN_PROGRAM_ID, data: mintEntry(BASE_MINT, 6).data });
  network.setAccount(QUOTE_MINT, { owner: TOKEN_PROGRAM_ID, data: mintEntry(QUOTE_MINT, 9).data });
}

describe('createPoolPipeline', () => {
  it('turns snapshots into ticks and candle events', () => {
    const clock = createFakeClock();
    const stream = createFakeStream();
    const pipeline = createPoolPipeline({ stream, clock, candleIntervals: ['1m'] });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    stream.emit(snapshot({}));
    expect(events.some(isTick)).toBe(true);
    expect(events.some((event) => 'type' in event && event.type === 'candle')).toBe(true);
    const tick = events.find(isTick);
    expect(tick?.health).toBe('fresh');
    expect(tick?.quoteReserveChangeWindowMs).toBe(60_000);
    pipeline.close();
  });

  it('emits stale without another account update when a pool goes silent', async () => {
    const clock = createFakeClock();
    const stream = createFakeStream();
    const pipeline = createPoolPipeline({ stream, clock, candleIntervals: ['1m'] });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    stream.emit(snapshot({ tsMs: clock.now() }));
    expect(events.some((event) => 'type' in event && event.type === 'stale')).toBe(false);
    await clock.advance(STALE_AFTER_MS);
    expect(events.some((event) => 'type' in event && event.type === 'stale')).toBe(false);
    await clock.advance(1);
    const stale = events.find((event) => 'type' in event && event.type === 'stale');
    expect(stale).toMatchObject({ type: 'stale', pool: POOL, stalenessMs: STALE_AFTER_MS + 1 });
    const staleTick = [...events].reverse().find(isTick);
    expect(staleTick?.health).toBe('stale');
    pipeline.close();
    expect(pipeline.pendingTimerCount()).toBe(0);
    expect(clock.pendingTimerCount()).toBe(0);
  });

  it('emits gap, closed, and migrated lifecycle events', () => {
    const clock = createFakeClock();
    const stream = createFakeStream();
    const pipeline = createPoolPipeline({ stream, clock, candleIntervals: ['1m'] });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    stream.emit(snapshot({ slot: 10 }));
    stream.emit({
      type: 'gap',
      version: 1,
      pool: POOL,
      venue: 'raydium-cpmm',
      slot: 14,
      tsMs: clock.now(),
      fromSlot: 10n,
      toSlot: 14n,
    });
    stream.emit(snapshot({ slot: 14, tsMs: clock.now() }));
    stream.emit({
      type: 'closed',
      version: 1,
      pool: POOL,
      venue: 'raydium-cpmm',
      slot: 15,
      tsMs: clock.now(),
      reason: 'pool account is closed',
    });
    stream.emit(snapshot({ pool: POOL_B, slot: 10 }));
    stream.emit({
      type: 'migrated',
      version: 1,
      pool: POOL_B,
      venue: 'pump-amm',
      slot: 11,
      tsMs: clock.now(),
      fromPool: POOL_B,
      toPool: null,
    });
    stream.emit(snapshot({ pool: POOL_B, slot: 12, tsMs: clock.now() }));
    expect(events.some((event) => 'type' in event && event.type === 'gap')).toBe(true);
    expect(events.some((event) => 'type' in event && event.type === 'closed')).toBe(true);
    expect(events.some((event) => 'type' in event && event.type === 'migrated')).toBe(true);
    const ticksAfterMigrate = events.filter(
      (event) => isTick(event) && event.pool === POOL_B && event.slot === 12,
    );
    expect(ticksAfterMigrate).toHaveLength(0);
    const closedTick = events.find((event) => isTick(event) && event.health === 'closed');
    expect(closedTick?.pool).toBe(POOL);
    pipeline.close();
  });

  it('keeps other pools running when one pool fails', () => {
    const clock = createFakeClock();
    const stream = createFakeStream();
    const pipeline = createPoolPipeline({ stream, clock, candleIntervals: ['1m'] });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    stream.emit({
      type: 'error',
      version: 1,
      pool: POOL_B,
      venue: null,
      slot: null,
      tsMs: clock.now(),
      reason: 'decimalsUnavailable',
      message: 'mint decimals unavailable',
    });
    stream.emit(snapshot({ pool: POOL }));
    expect(events.some((event) => 'type' in event && event.type === 'error')).toBe(true);
    expect(events.some((event) => isTick(event) && event.pool === POOL)).toBe(true);
    expect(events.some((event) => isTick(event) && event.pool === POOL_B)).toBe(false);
    pipeline.close();
  });

  it('serializes ticks with string raw reserves', () => {
    const clock = createFakeClock();
    const stream = createFakeStream();
    const pipeline = createPoolPipeline({ stream, clock, candleIntervals: ['1m'] });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    stream.emit(snapshot({}));
    const tick = events.find(isTick);
    expect(tick).toBeDefined();
    const json = pipeline.serialize(tick!) as Record<string, unknown>;
    expect(json.baseReserve).toBe('2000000');
    expect(json.quoteReserve).toBe('4000000000');
    expect(serializeJson(tick)).toEqual(json);
    pipeline.close();
  });

  it('maps accountClosed errors to closed events and forwards providerSwitch', () => {
    const clock = createFakeClock();
    const stream = createFakeStream();
    const pipeline = createPoolPipeline({ stream, clock });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    stream.emit(snapshot({}));
    stream.emit({
      type: 'error',
      version: 1,
      pool: POOL,
      venue: 'raydium-cpmm',
      slot: 11,
      tsMs: clock.now(),
      reason: 'accountClosed',
      message: 'pool account is closed',
    });
    stream.emit({
      type: 'providerSwitch',
      version: 1,
      pool: null,
      venue: null,
      slot: null,
      tsMs: clock.now(),
      from: 'primary',
      to: 'fallback',
      reason: 'primary down',
    });
    expect(events.some((event) => 'type' in event && event.type === 'closed')).toBe(true);
    expect(events.some((event) => 'type' in event && event.type === 'providerSwitch')).toBe(true);
    pipeline.close();
  });

  it('exposes an async iterable of pipeline output', async () => {
    const clock = createFakeClock();
    const stream = createFakeStream();
    const pipeline = createPoolPipeline({ stream, clock, candleIntervals: ['1m'] });
    const iterator = pipeline.events()[Symbol.asyncIterator]();
    const pending = iterator.next();
    stream.emit(snapshot({}));
    const first = await pending;
    expect(first.done).toBe(false);
    await pipeline.watch([POOL]);
    const stopped = iterator.return?.();
    expect(stopped).toBeDefined();
    pipeline.close();
    let end = await iterator.next();
    while (!end.done) {
      end = await iterator.next();
    }
    expect(end.done).toBe(true);
  });

  it('produces a stale event from a live silent pool without another account update', async () => {
    const clock = createFakeClock();
    const network = createFakeNetwork();
    seedCpmm(network);
    const config = testConfig({ fallback: false });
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
      pingIntervalMs: 60_000,
      pingTimeoutMs: 200,
      slotSilenceMs: 60_000,
    });
    const stream = createPoolStream({
      rpc,
      hub,
      registry: createVenueRegistry(),
      config,
      clock,
    });
    const pipeline = createPoolPipeline({
      stream,
      clock,
      candleIntervals: config.candleIntervals,
    });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    await pipeline.watch([POOL]);
    await waitFor(() => events.some(isTick));
    await clock.advance(STALE_AFTER_MS + 1);
    expect(events.some((event) => 'type' in event && event.type === 'stale')).toBe(true);
    pipeline.close();
    hub.close();
    rpc.close();
  });

  it('stops ticks after a completed launch curve migrates', async () => {
    const clock = createFakeClock();
    const network = createFakeNetwork();
    const config = testConfig({ fallback: false, baseMint: BASE_MINT });
    network.setAccount(BASE_MINT, { owner: TOKEN_PROGRAM_ID, data: mintEntry(BASE_MINT, 6).data });
    network.setAccount(QUOTE_MINT, {
      owner: TOKEN_PROGRAM_ID,
      data: mintEntry(QUOTE_MINT, 9).data,
    });
    network.setAccount(PUMP_POOL, {
      owner: PUMPFUN_PROGRAM_ID,
      data: encodePumpfunAccount({
        virtualTokenReserves: 2_000_000n,
        virtualQuoteReserves: 4_000_000_000n,
        complete: false,
      }),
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
    });
    const stream = createPoolStream({
      rpc,
      hub,
      registry: createVenueRegistry(),
      config,
      clock,
    });
    const pipeline = createPoolPipeline({ stream, clock, candleIntervals: ['1m'] });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    await pipeline.watch([PUMP_POOL]);
    await waitFor(() => events.some(isTick));
    network.setAccount(PUMP_POOL, {
      owner: PUMPFUN_PROGRAM_ID,
      data: encodePumpfunAccount({
        virtualTokenReserves: 2_000_000n,
        virtualQuoteReserves: 4_000_000_000n,
        complete: true,
      }),
    });
    network.emitAccount(PUMP_POOL, 20);
    await waitFor(() => events.some((event) => 'type' in event && event.type === 'migrated'));
    const ticksBefore = events.filter(isTick).length;
    network.emitAccount(PUMP_POOL, 21);
    await new Promise((resolve) => setImmediate(resolve));
    expect(events.filter(isTick)).toHaveLength(ticksBefore);
    pipeline.close();
    hub.close();
    rpc.close();
  });

  it('prices a staggered same-slot update without a gap once the vaults arrive', async () => {
    const clock = createFakeClock();
    const network = createFakeNetwork();
    seedCpmm(network);
    const config = testConfig({ fallback: false });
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
      pingIntervalMs: 60_000,
      pingTimeoutMs: 200,
      slotSilenceMs: 60_000,
    });
    const stream = createPoolStream({
      rpc,
      hub,
      registry: createVenueRegistry(),
      config,
      clock,
    });
    const pipeline = createPoolPipeline({
      stream,
      clock,
      candleIntervals: config.candleIntervals,
    });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    await pipeline.watch([POOL]);
    await waitFor(() => events.some(isTick));
    const ticksBefore = events.filter(isTick).length;
    network.setAccount(BASE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n).data,
    });
    network.setAccount(QUOTE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(QUOTE_VAULT, QUOTE_MINT, 4_000_000_000n).data,
    });
    network.emitAccount(POOL, 15);
    await new Promise((resolve) => setImmediate(resolve));
    expect(events.filter(isTick)).toHaveLength(ticksBefore);
    expect(events.some((event) => 'type' in event && event.type === 'gap')).toBe(false);
    await clock.advance(100);
    network.emitAccount(BASE_VAULT, 15);
    network.emitAccount(QUOTE_VAULT, 15);
    await waitFor(() =>
      events.some((event) => isTick(event) && event.slot === 15 && event.priceQuotePerBase === 4),
    );
    const newTicks = events.filter((event) => isTick(event) && event.slot === 15);
    expect(newTicks).toHaveLength(1);
    expect(events.some((event) => 'type' in event && event.type === 'gap')).toBe(false);
    pipeline.close();
    hub.close();
    rpc.close();
  });

  it('resyncs and emits a gap when a related account is still behind after the settle window', async () => {
    const clock = createFakeClock();
    const network = createFakeNetwork();
    seedCpmm(network);
    const config = testConfig({ fallback: false });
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
      pingIntervalMs: 60_000,
      pingTimeoutMs: 200,
      slotSilenceMs: 60_000,
    });
    const stream = createPoolStream({
      rpc,
      hub,
      registry: createVenueRegistry(),
      config,
      clock,
    });
    const pipeline = createPoolPipeline({
      stream,
      clock,
      candleIntervals: config.candleIntervals,
    });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    await pipeline.watch([POOL]);
    await waitFor(() => events.some(isTick));
    network.setAccount(BASE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n).data,
    });
    network.emitAccount(BASE_VAULT, 18);
    await new Promise((resolve) => setImmediate(resolve));
    await clock.advance(config.settleMs - 1);
    expect(events.some((event) => 'type' in event && event.type === 'gap')).toBe(false);
    expect(events.some((event) => isTick(event) && event.slot === 18)).toBe(false);
    await clock.advance(1);
    await waitFor(() => events.some((event) => 'type' in event && event.type === 'gap'));
    await waitFor(() =>
      events.some(
        (event) =>
          isTick(event) && event.slot !== null && event.slot >= 18 && event.priceQuotePerBase === 4,
      ),
    );
    const torn = events.filter(
      (event) =>
        isTick(event) && event.baseReserve === 1_000_000n && event.quoteReserve !== 4_000_000_000n,
    );
    expect(torn).toHaveLength(0);
    pipeline.close();
    hub.close();
    rpc.close();
  });

  it('emits a consistent live update immediately without waiting for the settle window', async () => {
    const clock = createFakeClock();
    const network = createFakeNetwork();
    seedCpmm(network);
    const config = testConfig({ fallback: false });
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
      pingIntervalMs: 60_000,
      pingTimeoutMs: 200,
      slotSilenceMs: 60_000,
    });
    const stream = createPoolStream({
      rpc,
      hub,
      registry: createVenueRegistry(),
      config,
      clock,
    });
    const pipeline = createPoolPipeline({
      stream,
      clock,
      candleIntervals: config.candleIntervals,
    });
    const events: PoolPipelineOutput[] = [];
    pipeline.onEvent((event) => {
      events.push(event);
    });
    await pipeline.watch([POOL]);
    await waitFor(() => events.some(isTick));
    const started = clock.now();
    network.setAccount(BASE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(BASE_VAULT, BASE_MINT, 1_000_000n).data,
    });
    network.setAccount(QUOTE_VAULT, {
      owner: TOKEN_PROGRAM_ID,
      data: vaultEntry(QUOTE_VAULT, QUOTE_MINT, 4_000_000_000n).data,
    });
    network.emitAccount(POOL, 16);
    network.emitAccount(BASE_VAULT, 16);
    network.emitAccount(QUOTE_VAULT, 16);
    await waitFor(() =>
      events.some((event) => isTick(event) && event.slot === 16 && event.priceQuotePerBase === 4),
    );
    expect(clock.now()).toBe(started);
    expect(events.some((event) => 'type' in event && event.type === 'gap')).toBe(false);
    pipeline.close();
    hub.close();
    rpc.close();
  });
});
