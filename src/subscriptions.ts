// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import type { ReconnectConfig } from './config.js';
import { computeBackoffMs } from './rpc/backoff.js';
import type { Clock } from './rpc/clock.js';
import type { AccountNotification, ReadOnlyRpc, SubscriptionConnection } from './rpc/client.js';
import { isAbortError } from './rpc/errors.js';

export class SubscriptionLimitError extends Error {
  override readonly name = 'SubscriptionLimitError';
  readonly limit: number;

  constructor(limit: number) {
    super(`Subscription limit ${limit} exceeded`);
    this.limit = limit;
  }
}

export type SubscriptionHubOptions = {
  readonly rpc: ReadOnlyRpc;
  readonly clock: Clock;
  readonly reconnect: ReconnectConfig;
  readonly subscriptionLimit: number;
  readonly pingIntervalMs?: number;
  readonly pingTimeoutMs?: number;
  readonly slotSilenceMs?: number;
};

export type AccountWatchListener = (notification: AccountNotification) => void;

export type SubscriptionHub = {
  watchAccount(account: Address, listener: AccountWatchListener): () => void;
  onResync(listener: () => void): () => void;
  whenReady(): Promise<void>;
  activeAccountCount(): number;
  pendingTimerCount(): number;
  close(): void;
};

type AccountWatch = {
  refs: number;
  readonly listeners: Set<AccountWatchListener>;
  abort: AbortController | undefined;
};

type HubPhase = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'closed';

const DEFAULT_PING_INTERVAL_MS = 15_000;
const DEFAULT_PING_TIMEOUT_MS = 5_000;
const DEFAULT_SLOT_SILENCE_MS = 20_000;

export function createSubscriptionHub(options: SubscriptionHubOptions): SubscriptionHub {
  const pingIntervalMs = options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
  const pingTimeoutMs = options.pingTimeoutMs ?? DEFAULT_PING_TIMEOUT_MS;
  const slotSilenceMs = options.slotSilenceMs ?? DEFAULT_SLOT_SILENCE_MS;

  const watches = new Map<Address, AccountWatch>();
  const resyncListeners = new Set<() => void>();
  const closed = new AbortController();

  let phase: HubPhase = 'idle';
  let connectionAbort: AbortController | undefined;
  let connection: SubscriptionConnection | undefined;
  let reconnectAttempt = 0;
  let lastSlotAt = 0;
  const timerHandles = new Set<ReturnType<Clock['setTimeout']>>();
  let pingHandle: ReturnType<Clock['setTimeout']> | undefined;
  let silenceHandle: ReturnType<Clock['setTimeout']> | undefined;
  let reconnectHandle: ReturnType<Clock['setTimeout']> | undefined;
  let connectGeneration = 0;
  let readyWaiters: Array<() => void> = [];
  let pendingSubscribes = 0;
  let resyncAfterReady = false;

  const stopSwitch = options.rpc.onSwitch(() => {
    void reconnect('provider switch');
  });

  function trackTimer(handler: () => void, ms: number): ReturnType<Clock['setTimeout']> {
    const handle = options.clock.setTimeout(() => {
      timerHandles.delete(handle);
      handler();
    }, ms);
    timerHandles.add(handle);
    return handle;
  }

  function clearTracked(handle: ReturnType<Clock['setTimeout']> | undefined): void {
    if (handle === undefined) return;
    options.clock.clearTimeout(handle);
    timerHandles.delete(handle);
  }

  function clearWatchdogs(): void {
    clearTracked(pingHandle);
    clearTracked(silenceHandle);
    pingHandle = undefined;
    silenceHandle = undefined;
  }

  function emitResync(): void {
    for (const listener of resyncListeners) {
      listener();
    }
  }

  function markReady(): void {
    const waiters = readyWaiters;
    readyWaiters = [];
    for (const waiter of waiters) {
      waiter();
    }
  }

  function schedulePing(): void {
    clearTracked(pingHandle);
    pingHandle = trackTimer(() => {
      pingHandle = undefined;
      void runPing();
    }, pingIntervalMs);
  }

  function scheduleSilenceCheck(): void {
    clearTracked(silenceHandle);
    silenceHandle = trackTimer(() => {
      silenceHandle = undefined;
      if (phase !== 'live') return;
      if (options.clock.now() - lastSlotAt >= slotSilenceMs) {
        void reconnect('slot silence');
        return;
      }
      scheduleSilenceCheck();
    }, slotSilenceMs);
  }

  async function runPing(): Promise<void> {
    if (phase !== 'live' || closed.signal.aborted) return;
    const timeout = new AbortController();
    const timer = trackTimer(() => {
      timeout.abort();
    }, pingTimeoutMs);
    try {
      await options.rpc.ping({ abortSignal: timeout.signal });
    } catch (error) {
      if (phase === 'live' && !closed.signal.aborted) {
        const reason = timeout.signal.aborted ? 'ping timeout' : 'ping failed';
        options.rpc.reportFailure(reason);
        void reconnect(reason);
        return;
      }
      if (!isAbortError(error) && phase === 'live') {
        void reconnect('ping failed');
        return;
      }
    } finally {
      clearTracked(timer);
    }
    if (phase === 'live') {
      schedulePing();
    }
  }

  async function pumpAccount(
    account: Address,
    watch: AccountWatch,
    active: SubscriptionConnection,
    signal: AbortSignal,
  ): Promise<void> {
    let handshakeDone = false;
    const finishHandshake = (): void => {
      if (handshakeDone) return;
      handshakeDone = true;
      pendingSubscribes = Math.max(0, pendingSubscribes - 1);
      maybeMarkReady();
    };
    try {
      const notifications = await active.subscribeAccount(account, { abortSignal: signal });
      finishHandshake();
      for await (const notification of notifications) {
        if (signal.aborted || phase !== 'live') return;
        for (const listener of watch.listeners) {
          listener(notification);
        }
      }
      if (!signal.aborted && phase === 'live') {
        void reconnect('subscription closed');
      }
    } catch (error) {
      finishHandshake();
      if (signal.aborted || closed.signal.aborted) return;
      options.rpc.reportFailure(error instanceof Error ? error.message : 'subscription error');
      void reconnect('subscription error');
    }
  }

  async function pumpSlots(active: SubscriptionConnection, signal: AbortSignal): Promise<void> {
    let handshakeDone = false;
    const finishHandshake = (): void => {
      if (handshakeDone) return;
      handshakeDone = true;
      pendingSubscribes = Math.max(0, pendingSubscribes - 1);
      maybeMarkReady();
    };
    try {
      const slots = await active.subscribeSlots({ abortSignal: signal });
      finishHandshake();
      for await (const _slot of slots) {
        if (signal.aborted || phase !== 'live') return;
        lastSlotAt = options.clock.now();
      }
      if (!signal.aborted && phase === 'live') {
        void reconnect('slot subscription closed');
      }
    } catch (error) {
      finishHandshake();
      if (signal.aborted || closed.signal.aborted) return;
      options.rpc.reportFailure(error instanceof Error ? error.message : 'slot subscription error');
      void reconnect('slot subscription error');
    }
  }

  function maybeMarkReady(): void {
    if (phase === 'live' && pendingSubscribes === 0) {
      markReady();
      if (resyncAfterReady) {
        resyncAfterReady = false;
        emitResync();
      }
    }
  }

  async function connect(): Promise<void> {
    if (closed.signal.aborted || watches.size === 0) {
      phase = closed.signal.aborted ? 'closed' : 'idle';
      return;
    }
    const generation = ++connectGeneration;
    phase = 'connecting';
    connectionAbort?.abort();
    connectionAbort = new AbortController();
    const signal = connectionAbort.signal;
    try {
      connection = options.rpc.openSubscriptionConnection(signal);
      phase = 'live';
      lastSlotAt = options.clock.now();
      reconnectAttempt = 0;
      pendingSubscribes = watches.size + 1;
      resyncAfterReady = true;
      void pumpSlots(connection, signal);
      for (const [account, watch] of watches) {
        watch.abort?.abort();
        watch.abort = new AbortController();
        const accountSignal = AbortSignal.any([signal, watch.abort.signal]);
        void pumpAccount(account, watch, connection, accountSignal);
      }
      schedulePing();
      scheduleSilenceCheck();
    } catch (error) {
      if (generation !== connectGeneration || closed.signal.aborted) return;
      options.rpc.reportFailure(error instanceof Error ? error.message : 'connect failed');
      void reconnect('connect failed');
    }
  }

  async function reconnect(reason: string): Promise<void> {
    if (closed.signal.aborted || phase === 'closed' || phase === 'reconnecting') {
      return;
    }
    if (watches.size === 0) {
      phase = 'idle';
      return;
    }
    phase = 'reconnecting';
    clearWatchdogs();
    connectionAbort?.abort();
    connectionAbort = undefined;
    connection = undefined;
    for (const watch of watches.values()) {
      watch.abort?.abort();
      watch.abort = undefined;
    }
    const delay = computeBackoffMs({
      attempt: reconnectAttempt,
      initialDelayMs: options.reconnect.initialDelayMs,
      maxDelayMs: options.reconnect.maxDelayMs,
      jitterRatio: options.reconnect.jitterRatio,
      random: options.clock.random(),
    });
    reconnectAttempt += 1;
    try {
      await new Promise<void>((resolve, reject) => {
        reconnectHandle = trackTimer(() => {
          reconnectHandle = undefined;
          resolve();
        }, delay);
        const onAbort = (): void => {
          clearTracked(reconnectHandle);
          reconnectHandle = undefined;
          reject(new Error('Aborted'));
        };
        closed.signal.addEventListener('abort', onAbort, { once: true });
      });
    } catch {
      return;
    }
    if (closed.signal.aborted) return;
    void reason;
    await connect();
  }

  function whenReady(): Promise<void> {
    if (phase === 'live' && pendingSubscribes === 0) return Promise.resolve();
    return new Promise((resolve) => {
      readyWaiters.push(resolve);
    });
  }

  function ensureConnected(): void {
    if (phase === 'idle' || phase === 'connecting') {
      if (phase === 'idle') {
        void connect();
      }
    }
  }

  return {
    watchAccount(account, listener) {
      if (closed.signal.aborted || phase === 'closed') {
        throw new Error('Subscription hub is closed');
      }
      let watch = watches.get(account);
      if (!watch) {
        const nextCount = watches.size + 2;
        if (nextCount > options.subscriptionLimit) {
          throw new SubscriptionLimitError(options.subscriptionLimit);
        }
        watch = { refs: 0, listeners: new Set(), abort: undefined };
        watches.set(account, watch);
        if (phase === 'live' && connection && connectionAbort) {
          watch.abort = new AbortController();
          const accountSignal = AbortSignal.any([connectionAbort.signal, watch.abort.signal]);
          pendingSubscribes += 1;
          void pumpAccount(account, watch, connection, accountSignal);
        }
      }
      watch.refs += 1;
      watch.listeners.add(listener);
      ensureConnected();
      return () => {
        const current = watches.get(account);
        if (!current) return;
        current.listeners.delete(listener);
        current.refs -= 1;
        if (current.refs > 0) return;
        current.abort?.abort();
        watches.delete(account);
        if (watches.size === 0) {
          clearWatchdogs();
          connectionAbort?.abort();
          connectionAbort = undefined;
          connection = undefined;
          phase = closed.signal.aborted ? 'closed' : 'idle';
        }
      };
    },
    onResync(listener) {
      resyncListeners.add(listener);
      return () => {
        resyncListeners.delete(listener);
      };
    },
    whenReady,
    activeAccountCount() {
      return watches.size;
    },
    pendingTimerCount() {
      return timerHandles.size;
    },
    close() {
      if (phase === 'closed') return;
      phase = 'closed';
      closed.abort();
      stopSwitch();
      clearWatchdogs();
      clearTracked(reconnectHandle);
      reconnectHandle = undefined;
      connectionAbort?.abort();
      connectionAbort = undefined;
      connection = undefined;
      for (const watch of watches.values()) {
        watch.abort?.abort();
      }
      watches.clear();
      resyncListeners.clear();
      markReady();
    },
  };
}
