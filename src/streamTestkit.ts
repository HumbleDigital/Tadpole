// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address, RpcSubscriptionsTransport, RpcTransport } from '@solana/kit';
import { loadTadpoleConfig, type TadpoleConfig } from './config.js';
import type { Clock, TimerHandle } from './rpc/clock.js';
import type { AccountInfoResult } from './rpc/client.js';

export type FakeAccount = {
  owner: Address;
  data: Uint8Array;
  lamports?: bigint;
  executable?: boolean;
};

type Timer = {
  readonly id: number;
  readonly at: number;
  readonly handler: () => void;
};

type SleepWaiter = {
  readonly at: number;
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
};

export type FakeClock = Clock & {
  advance(ms: number): Promise<void>;
  pendingTimerCount(): number;
};

export function createFakeClock(startMs = 1_000): FakeClock {
  let now = startMs;
  let nextId = 1;
  const timers = new Map<number, Timer>();
  const sleeps: SleepWaiter[] = [];

  async function flush(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }

  function abortError(): Error {
    const error = new Error('Aborted');
    error.name = 'AbortError';
    return error;
  }

  return {
    now: () => now,
    random: () => 0.5,
    pendingTimerCount() {
      return timers.size + sleeps.length;
    },
    setTimeout(handler, ms) {
      const id = nextId;
      nextId += 1;
      timers.set(id, { id, at: now + ms, handler });
      return id;
    },
    clearTimeout(handle: TimerHandle) {
      if (typeof handle === 'number') {
        timers.delete(handle);
      }
    },
    sleep(ms, signal) {
      if (signal?.aborted) {
        return Promise.reject(abortError());
      }
      void ms;
      return Promise.resolve();
    },
    async advance(ms) {
      const target = now + ms;
      while (true) {
        const dueTimers = [...timers.values()].filter((timer) => timer.at <= target);
        const dueSleeps = sleeps.filter((waiter) => waiter.at <= target);
        if (dueTimers.length === 0 && dueSleeps.length === 0) break;
        const nextAt = Math.min(
          ...dueTimers.map((timer) => timer.at),
          ...dueSleeps.map((waiter) => waiter.at),
        );
        now = nextAt;
        for (const timer of dueTimers.filter((entry) => entry.at === nextAt)) {
          timers.delete(timer.id);
          timer.handler();
        }
        for (const waiter of [...dueSleeps.filter((entry) => entry.at === nextAt)]) {
          const index = sleeps.indexOf(waiter);
          if (index >= 0) sleeps.splice(index, 1);
          waiter.resolve();
        }
        await flush();
      }
      now = target;
      await flush();
    },
  };
}

type ChannelListener = (data: unknown) => void;

type FakeChannel = {
  on(event: string, handler: ChannelListener): () => void;
  send(message: { id?: string; method?: string; params?: unknown[] }): Promise<void>;
  emitAccount(account: Address, slot: number, value: FakeAccount | null): void;
  emitSlot(slot: number): void;
  close(): void;
  fail(error: Error): void;
  readonly subscriptions: Map<number, { kind: 'account' | 'slot'; account?: Address }>;
};

export type FakeNetwork = {
  slot: number;
  accounts: Map<string, FakeAccount>;
  httpCalls: Array<{ url: string; method: string }>;
  subscriptionConnects: string[];
  accountSubscribeCalls: Array<{ url: string; account: string }>;
  stallPings: boolean;
  failPrimaryHttp: boolean;
  channels: FakeChannel[];
  setAccount(address: Address, account: FakeAccount): void;
  emitAccount(address: Address, slot: number, account?: FakeAccount | null): void;
  emitSlot(slot?: number): void;
  closeSockets(): void;
  failSockets(error?: Error): void;
  createHttpTransport(url: string): RpcTransport;
  createSubscriptionTransport(url: string): RpcSubscriptionsTransport;
};

function encodeAccount(account: FakeAccount) {
  return {
    lamports: Number(account.lamports ?? 1n),
    owner: account.owner,
    executable: account.executable ?? false,
    data: [Buffer.from(account.data).toString('base64'), 'base64'],
    rentEpoch: 0,
    space: account.data.length,
  };
}

export function createFakeNetwork(initial: Record<string, FakeAccount> = {}): FakeNetwork {
  const accounts = new Map<string, FakeAccount>(Object.entries(initial));
  const network: FakeNetwork = {
    slot: 10,
    accounts,
    httpCalls: [],
    subscriptionConnects: [],
    accountSubscribeCalls: [],
    stallPings: false,
    failPrimaryHttp: false,
    channels: [],
    setAccount(address, account) {
      accounts.set(address, account);
    },
    emitAccount(address, slot, account) {
      network.slot = Math.max(network.slot, slot);
      if (account !== undefined) {
        if (account === null) accounts.delete(address);
        else accounts.set(address, account);
      }
      const stored = accounts.get(address) ?? null;
      for (const channel of network.channels) {
        channel.emitAccount(address, slot, stored);
      }
    },
    emitSlot(slot) {
      network.slot = slot ?? network.slot + 1;
      for (const channel of network.channels) {
        channel.emitSlot(network.slot);
      }
    },
    closeSockets() {
      for (const channel of [...network.channels]) {
        channel.close();
      }
    },
    failSockets(error = new Error('socket failed')) {
      for (const channel of [...network.channels]) {
        channel.fail(error);
      }
    },
    createHttpTransport(url) {
      return (async ({ payload, signal }) => {
        const body = payload as { id?: string; method: string; params: unknown[] };
        network.httpCalls.push({ url, method: body.method });
        const id = body.id ?? '1';
        if (network.failPrimaryHttp && url.includes('primary')) {
          throw new Error('primary down');
        }
        if (body.method === 'getSlot') {
          if (network.stallPings) {
            await new Promise((_, reject) => {
              signal?.addEventListener(
                'abort',
                () => {
                  const error = new Error('Aborted');
                  error.name = 'AbortError';
                  reject(error);
                },
                { once: true },
              );
            });
          }
          return { jsonrpc: '2.0', id, result: network.slot };
        }
        if (body.method === 'getAccountInfo') {
          const address = String(body.params[0]);
          const account = accounts.get(address);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              context: { slot: network.slot },
              value: account ? encodeAccount(account) : null,
            },
          };
        }
        if (body.method === 'getMultipleAccounts') {
          const keys = body.params[0] as string[];
          return {
            jsonrpc: '2.0',
            id,
            result: {
              context: { slot: network.slot },
              value: keys.map((key) => {
                const account = accounts.get(key);
                return account ? encodeAccount(account) : null;
              }),
            },
          };
        }
        throw new Error(`unexpected method ${body.method}`);
      }) as RpcTransport;
    },
    createSubscriptionTransport(url) {
      network.subscriptionConnects.push(url);
      const channel = createFakeChannel(network, url);
      network.channels.push(channel);
      return (async (plan: {
        signal: AbortSignal;
        execute: (config: { channel: unknown; signal: AbortSignal }) => Promise<unknown>;
      }) => {
        const onAbort = (): void => {
          channel.close();
        };
        plan.signal.addEventListener('abort', onAbort, { once: true });
        try {
          return await plan.execute({ channel, signal: plan.signal });
        } finally {
          plan.signal.removeEventListener('abort', onAbort);
        }
      }) as RpcSubscriptionsTransport;
    },
  };
  return network;
}

function createFakeChannel(network: FakeNetwork, url: string): FakeChannel {
  const listeners: Record<string, ChannelListener[]> = {
    message: [],
    error: [],
  };
  const subscriptions = new Map<number, { kind: 'account' | 'slot'; account?: Address }>();
  let nextSub = 1;
  let closed = false;

  function emit(message: unknown): void {
    for (const handler of listeners.message ?? []) {
      handler(message);
    }
  }

  return {
    subscriptions,
    on(event, handler) {
      listeners[event] ??= [];
      listeners[event].push(handler);
      return () => undefined;
    },
    async send(message) {
      if (closed) throw new Error('channel closed');
      const method = message.method ?? '';
      const reply = (result: unknown): void => {
        setTimeout(() => emit({ id: message.id, jsonrpc: '2.0', result }), 0);
      };
      if (method === 'accountSubscribe') {
        const account = String(message.params?.[0]) as Address;
        const id = nextSub;
        nextSub += 1;
        subscriptions.set(id, { kind: 'account', account });
        network.accountSubscribeCalls.push({ url, account });
        reply(id);
        return;
      }
      if (method === 'slotSubscribe') {
        const id = nextSub;
        nextSub += 1;
        subscriptions.set(id, { kind: 'slot' });
        reply(id);
        return;
      }
      if (method === 'accountUnsubscribe' || method === 'slotUnsubscribe') {
        const id = Number(message.params?.[0]);
        subscriptions.delete(id);
        reply(true);
        return;
      }
      reply(0);
    },
    emitAccount(account, slot, value) {
      for (const [id, sub] of subscriptions) {
        if (sub.kind !== 'account' || sub.account !== account) continue;
        emit({
          jsonrpc: '2.0',
          method: 'accountNotification',
          params: {
            subscription: id,
            result: {
              context: { slot },
              value: value ? encodeAccount(value) : null,
            },
          },
        });
      }
    },
    emitSlot(slot) {
      for (const [id, sub] of subscriptions) {
        if (sub.kind !== 'slot') continue;
        emit({
          jsonrpc: '2.0',
          method: 'slotNotification',
          params: {
            subscription: id,
            result: { parent: slot - 1, root: slot - 1, slot },
          },
        });
      }
    },
    close() {
      if (closed) return;
      closed = true;
      const index = network.channels.indexOf(this);
      if (index >= 0) network.channels.splice(index, 1);
      for (const handler of listeners.error ?? []) {
        handler(new Error('channel closed'));
      }
    },
    fail(error) {
      for (const handler of listeners.error ?? []) {
        handler(error);
      }
    },
  };
}

export function testConfig(
  overrides: {
    subscriptionLimit?: number;
    failoverAfter?: number;
    maxAttempts?: number;
    fallback?: boolean;
    baseMint?: Address;
  } = {},
): TadpoleConfig {
  const config = loadTadpoleConfig({
    argv: [],
    env: {
      TADPOLE_RPC_URL: 'https://primary.example/rpc',
      ...(overrides.fallback === false
        ? {}
        : { TADPOLE_RPC_FALLBACK_URL: 'https://fallback.example/rpc' }),
      ...(overrides.baseMint ? { TADPOLE_BASE_MINT: overrides.baseMint } : {}),
    },
    cwd: '/tmp',
    readFile: () => {
      throw new Error('missing');
    },
  });
  return {
    ...config,
    subscriptionLimit: overrides.subscriptionLimit ?? config.subscriptionLimit,
    reconnect: {
      ...config.reconnect,
      maxAttempts: overrides.maxAttempts ?? 4,
      initialDelayMs: 10,
      maxDelayMs: 40,
      jitterRatio: 0,
      failoverAfter: overrides.failoverAfter ?? 2,
    },
  };
}

export function accountInfo(
  slot: bigint,
  owner: Address,
  data: Uint8Array,
  lamports = 1n,
): AccountInfoResult {
  return { slot, lamports, owner, executable: false, data };
}
