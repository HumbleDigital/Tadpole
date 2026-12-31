// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import { createPoolMetrics, serializeJson, STALE_AFTER_MS, type PoolMetrics } from './metrics.js';
import type { PoolStream, PoolStreamEvent } from './poolStream.js';
import type { Clock, TimerHandle } from './rpc/clock.js';
import type {
  CandleEvent,
  ClosedEvent,
  ErrorEvent,
  GapEvent,
  MigratedEvent,
  PoolTick,
  ProviderSwitchEvent,
  StaleEvent,
} from './types.js';

export type PoolPipelineTick = PoolTick;

export type PoolPipelineOutput =
  | PoolTick
  | CandleEvent
  | StaleEvent
  | GapEvent
  | ClosedEvent
  | MigratedEvent
  | ErrorEvent
  | ProviderSwitchEvent;

export type PoolPipelineOptions = {
  readonly stream: PoolStream;
  readonly clock: Clock;
  readonly candleIntervals?: readonly string[];
};

export type PoolPipeline = {
  watch(pools: readonly Address[]): Promise<void>;
  onEvent(listener: (event: PoolPipelineOutput) => void): () => void;
  events(): AsyncIterable<PoolPipelineOutput>;
  serialize(event: PoolPipelineOutput): unknown;
  pendingTimerCount(): number;
  metrics: PoolMetrics;
  close(): void;
};

function isTick(event: PoolPipelineOutput): event is PoolTick {
  return !('type' in event);
}

export function createPoolPipeline(options: PoolPipelineOptions): PoolPipeline {
  const candleIntervals = options.candleIntervals ?? ['1m'];
  const metrics = createPoolMetrics({ clock: options.clock, candleIntervals });
  const listeners = new Set<(event: PoolPipelineOutput) => void>();
  const staleTimers = new Map<Address, TimerHandle>();
  const closedPools = new Set<Address>();
  const migratedPools = new Set<Address>();
  const streamGaps = new Set<Address>();
  const queue: PoolPipelineOutput[] = [];
  const waiters: Array<(result: IteratorResult<PoolPipelineOutput>) => void> = [];
  let closed = false;

  function emit(event: PoolPipelineOutput): void {
    if (closed) return;
    for (const listener of listeners) {
      listener(event);
    }
    const waiter = waiters.shift();
    if (waiter) {
      waiter({ value: event, done: false });
      return;
    }
    queue.push(event);
  }

  function emitAll(events: readonly (PoolPipelineOutput | undefined)[]): void {
    for (const event of events) {
      if (event) emit(event);
    }
  }

  function clearStaleTimer(pool: Address): void {
    const handle = staleTimers.get(pool);
    if (handle === undefined) return;
    options.clock.clearTimeout(handle);
    staleTimers.delete(pool);
  }

  function scheduleStaleTimer(pool: Address): void {
    clearStaleTimer(pool);
    if (closed || closedPools.has(pool) || migratedPools.has(pool)) return;
    const handle = options.clock.setTimeout(() => {
      staleTimers.delete(pool);
      onStaleTimer(pool);
    }, STALE_AFTER_MS + 1);
    staleTimers.set(pool, handle);
  }

  function onStaleTimer(pool: Address): void {
    if (closed || closedPools.has(pool) || migratedPools.has(pool)) return;
    try {
      const freshness = metrics.applyFreshness(pool);
      emitAll([freshness.tick, freshness.stale]);
    } catch (error) {
      emitPoolError(pool, error);
    }
  }

  function emitPoolError(pool: Address | null, error: unknown): void {
    const message = error instanceof Error ? error.message : 'pool pipeline failed';
    const event: ErrorEvent = {
      type: 'error',
      version: 1,
      pool,
      venue: pool ? (metrics.getState(pool)?.venue ?? null) : null,
      slot: pool ? (metrics.getState(pool)?.lastSlot ?? null) : null,
      tsMs: options.clock.now(),
      reason: 'decodeFailed',
      message,
    };
    emit(event);
  }

  function emitClosed(event: ClosedEvent): void {
    if (closedPools.has(event.pool)) return;
    closedPools.add(event.pool);
    clearStaleTimer(event.pool);
    const tick = metrics.applyClosed(event);
    emitAll([tick, event]);
  }

  function handleSnapshot(event: Extract<PoolStreamEvent, { type: 'snapshot' }>): void {
    if (closedPools.has(event.pool) || migratedPools.has(event.pool)) return;
    const result = metrics.applySnapshot(event);
    if (result.gap && !streamGaps.has(event.pool)) emit(result.gap);
    streamGaps.delete(event.pool);
    if (result.tick) emit(result.tick);
    for (const candle of result.candles) {
      emit(candle);
    }
    if (result.tick) scheduleStaleTimer(event.pool);
  }

  function handleStreamEvent(event: PoolStreamEvent): void {
    if (closed) return;
    try {
      if (event.type === 'snapshot') {
        handleSnapshot(event);
        return;
      }
      if (event.type === 'migrated') {
        migratedPools.add(event.pool);
        clearStaleTimer(event.pool);
        metrics.applyMigrated(event);
        emit(event);
        return;
      }
      if (event.type === 'closed') {
        emitClosed(event);
        return;
      }
      if (event.type === 'error') {
        emit(event);
        if (event.reason === 'accountClosed' && event.pool) {
          emitClosed({
            type: 'closed',
            version: 1,
            pool: event.pool,
            venue: event.venue,
            slot: event.slot,
            tsMs: event.tsMs,
            reason: event.message,
          });
        }
        return;
      }
      if (event.type === 'gap') {
        streamGaps.add(event.pool);
        emit(event);
        return;
      }
      if (event.type === 'providerSwitch') {
        emit(event);
      }
    } catch (error) {
      const pool = 'pool' in event ? event.pool : null;
      emitPoolError(pool, error);
    }
  }

  const stop = options.stream.onEvent(handleStreamEvent);

  return {
    metrics,
    async watch(pools) {
      await options.stream.watch(pools);
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    events() {
      return {
        [Symbol.asyncIterator]() {
          return {
            next(): Promise<IteratorResult<PoolPipelineOutput>> {
              if (queue.length > 0) {
                const value = queue.shift();
                if (value) return Promise.resolve({ value, done: false });
              }
              if (closed) {
                return Promise.resolve({ value: undefined, done: true });
              }
              return new Promise((resolve) => {
                waiters.push(resolve);
              });
            },
            return(): Promise<IteratorResult<PoolPipelineOutput>> {
              closed = true;
              while (waiters.length > 0) {
                const waiter = waiters.shift();
                waiter?.({ value: undefined, done: true });
              }
              return Promise.resolve({ value: undefined, done: true });
            },
          };
        },
      };
    },
    serialize(event) {
      return serializeJson(event);
    },
    pendingTimerCount() {
      return staleTimers.size;
    },
    close() {
      if (closed) return;
      closed = true;
      stop();
      for (const pool of [...staleTimers.keys()]) {
        clearStaleTimer(pool);
      }
      options.stream.close();
      listeners.clear();
      while (waiters.length > 0) {
        const waiter = waiters.shift();
        waiter?.({ value: undefined, done: true });
      }
    },
  };
}

export { isTick };
