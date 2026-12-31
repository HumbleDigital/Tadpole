// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { address, type RpcSubscriptionsTransport } from '@solana/kit';
import { describe, expect, it } from 'vitest';
import { loadTadpoleConfig } from '../config.js';
import { createReadOnlyRpc } from './client.js';
import type { Clock } from './clock.js';

const ACCOUNT = address('So11111111111111111111111111111111111111112');
const OWNER = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

function clock(): Clock {
  return {
    now: () => 0,
    random: () => 0.5,
    sleep: async () => undefined,
    setTimeout: (handler, ms) => setTimeout(handler, ms),
    clearTimeout: (handle) => {
      clearTimeout(handle);
    },
  };
}

function config() {
  return loadTadpoleConfig({
    argv: [],
    env: { TADPOLE_RPC_URL: 'https://primary.example/rpc' },
    cwd: '/tmp',
    readFile: () => {
      throw new Error('missing');
    },
  });
}

function createFakeChannel() {
  const listeners: Record<string, Array<(data: unknown) => void>> = {
    message: [],
    error: [],
  };
  return {
    on(event: string, handler: (data: unknown) => void) {
      listeners[event] ??= [];
      listeners[event].push(handler);
      return () => undefined;
    },
    async send(message: { id?: string }) {
      setTimeout(() => {
        for (const handler of listeners.message ?? []) {
          handler({ id: message.id, jsonrpc: '2.0', result: 99 });
        }
      }, 0);
    },
    emitNotification(result: unknown) {
      for (const handler of listeners.message ?? []) {
        handler({
          jsonrpc: '2.0',
          method: 'accountNotification',
          params: { subscription: 99, result },
        });
      }
    },
  };
}

describe('subscribeAccount', () => {
  it('yields account notifications from the injected subscription transport', async () => {
    const signals: AbortSignal[] = [];
    const channel = createFakeChannel();
    const transport = (async (plan: {
      signal: AbortSignal;
      execute: (config: { channel: unknown; signal: AbortSignal }) => Promise<unknown>;
    }) => {
      signals.push(plan.signal);
      return plan.execute({ channel, signal: plan.signal });
    }) as RpcSubscriptionsTransport;

    const rpc = createReadOnlyRpc(config(), {
      clock: clock(),
      createHttpTransport: () => async () => ({}) as never,
      createSubscriptionTransport: () => transport,
    });

    const abort = new AbortController();
    const subscription = rpc.subscribeAccount(ACCOUNT, { abortSignal: abort.signal });
    const iterator = subscription[Symbol.asyncIterator]();
    const pending = iterator.next();
    await new Promise((resolve) => setTimeout(resolve, 20));
    channel.emitNotification({
      context: { slot: 7 },
      value: {
        lamports: 3,
        owner: OWNER,
        executable: false,
        data: [Buffer.from('tick').toString('base64'), 'base64'],
        rentEpoch: 0,
        space: 4,
      },
    });
    const first = await pending;
    abort.abort();
    rpc.close();
    expect(first.value?.slot).toBe(7n);
    expect(signals.length).toBeGreaterThan(0);
  });
});
