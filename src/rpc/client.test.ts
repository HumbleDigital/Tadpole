// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import {
  address,
  SolanaError,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  type RpcTransport,
} from '@solana/kit';
import { describe, expect, it } from 'vitest';
import { loadTadpoleConfig, type TadpoleConfig } from '../config.js';
import type { Clock } from './clock.js';
import { createReadOnlyRpc } from './client.js';
import { RpcReadError } from './errors.js';

const ACCOUNT = address('So11111111111111111111111111111111111111112');
const OWNER = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

function testConfig(
  overrides?: Partial<TadpoleConfig['reconnect']> & { fallback?: boolean },
): TadpoleConfig {
  const config = loadTadpoleConfig({
    argv: [],
    env: {
      TADPOLE_RPC_URL: 'https://primary.example/rpc',
      ...(overrides?.fallback === false
        ? {}
        : { TADPOLE_RPC_FALLBACK_URL: 'https://fallback.example/rpc' }),
    },
    cwd: '/tmp',
    readFile: () => {
      throw new Error('missing');
    },
  });
  return {
    ...config,
    reconnect: {
      ...config.reconnect,
      maxAttempts: overrides?.maxAttempts ?? 4,
      initialDelayMs: overrides?.initialDelayMs ?? 100,
      maxDelayMs: overrides?.maxDelayMs ?? 400,
      jitterRatio: overrides?.jitterRatio ?? 0,
      failoverAfter: overrides?.failoverAfter ?? 2,
    },
  };
}

function fakeClock(random = 0.5): Clock & { sleeps: number[] } {
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => 1_000,
    random: () => random,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    setTimeout: (handler, ms) => setTimeout(handler, ms),
    clearTimeout: (handle) => {
      clearTimeout(handle);
    },
  };
}

function accountResult() {
  return {
    jsonrpc: '2.0' as const,
    id: '1',
    result: {
      context: { slot: 42 },
      value: {
        lamports: 10,
        owner: OWNER,
        executable: false,
        data: [Buffer.from('hello').toString('base64'), 'base64'],
        rentEpoch: 0,
        space: 5,
      },
    },
  };
}

function asTransport(
  impl: (args: { payload: unknown; signal?: AbortSignal }) => Promise<unknown>,
): RpcTransport {
  return (async (args) => impl(args)) as RpcTransport;
}

describe('createReadOnlyRpc', () => {
  it('retries transient errors with capped backoff and jitter bounds', async () => {
    const clock = fakeClock(0);
    let calls = 0;
    const signals: AbortSignal[] = [];
    const transport = asTransport(async ({ signal }) => {
      calls += 1;
      if (signal) signals.push(signal);
      if (calls < 3) {
        throw new Error('temporary');
      }
      return accountResult();
    });

    const rpc = createReadOnlyRpc(testConfig({ jitterRatio: 0.2, failoverAfter: 10 }), {
      clock,
      createHttpTransport: () => transport,
    });

    const info = await rpc.getAccountInfo(ACCOUNT);
    expect(info?.slot).toBe(42n);
    expect(clock.sleeps).toEqual([80, 160]);
    expect(new Set(signals).size).toBe(signals.length);
  });

  it('honors Retry-After on HTTP 429', async () => {
    const clock = fakeClock();
    let calls = 0;
    const rpc = createReadOnlyRpc(testConfig({ failoverAfter: 10 }), {
      clock,
      createHttpTransport: () =>
        asTransport(async () => {
          calls += 1;
          if (calls === 1) {
            throw new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, {
              statusCode: 429,
              headers: new Headers({ 'retry-after': '2' }),
              message: 'slow down',
            });
          }
          return accountResult();
        }),
    });

    await rpc.getAccountInfo(ACCOUNT);
    expect(clock.sleeps).toEqual([2000]);
  });

  it('fails over after repeated failures and emits a switch event', async () => {
    const clock = fakeClock();
    const seen: string[] = [];
    const switches: string[] = [];
    const rpc = createReadOnlyRpc(testConfig({ failoverAfter: 2, maxAttempts: 4 }), {
      clock,
      createHttpTransport: (url) => {
        seen.push(url);
        return asTransport(async () => {
          if (url.includes('primary')) {
            throw new Error('primary down');
          }
          return accountResult();
        });
      },
    });
    const envelopes: Array<{
      version: number;
      pool: unknown;
      venue: unknown;
      slot: unknown;
      tsMs: number;
    }> = [];
    rpc.onSwitch((event) => {
      switches.push(`${event.from}->${event.to}`);
      envelopes.push({
        version: event.version,
        pool: event.pool,
        venue: event.venue,
        slot: event.slot,
        tsMs: event.tsMs,
      });
    });

    const info = await rpc.getAccountInfo(ACCOUNT);
    expect(info?.lamports).toBe(10n);
    expect(rpc.currentProvider()).toBe('fallback');
    expect(switches).toEqual(['primary->fallback']);
    expect(envelopes).toEqual([{ version: 1, pool: null, venue: null, slot: null, tsMs: 1_000 }]);
    expect(seen.some((url) => url.includes('fallback'))).toBe(true);
  });

  it('uses a fresh AbortSignal for each connection attempt', async () => {
    const signals: AbortSignal[] = [];
    let calls = 0;
    const rpc = createReadOnlyRpc(testConfig({ failoverAfter: 10, maxAttempts: 3 }), {
      clock: fakeClock(),
      createHttpTransport: () =>
        asTransport(async ({ signal }) => {
          calls += 1;
          if (signal) signals.push(signal);
          if (calls < 3) throw new Error('again');
          return accountResult();
        }),
    });
    await rpc.getAccountInfo(ACCOUNT);
    expect(signals).toHaveLength(3);
    expect(signals[0]).not.toBe(signals[1]);
    expect(signals[1]).not.toBe(signals[2]);
  });

  it('does not expose transaction send methods', () => {
    const rpc = createReadOnlyRpc(testConfig(), {
      clock: fakeClock(),
      createHttpTransport: () => asTransport(async () => accountResult()),
    });
    expect('sendTransaction' in rpc).toBe(false);
    expect('signTransaction' in rpc).toBe(false);
  });

  it('reads multiple accounts and pings the active provider', async () => {
    const methods: string[] = [];
    const rpc = createReadOnlyRpc(testConfig(), {
      clock: fakeClock(),
      createHttpTransport: () =>
        asTransport(async ({ payload }) => {
          const method = (payload as { method: string }).method;
          methods.push(method);
          if (method === 'getSlot') {
            return { jsonrpc: '2.0', id: '1', result: 9 };
          }
          return {
            jsonrpc: '2.0',
            id: '1',
            result: {
              context: { slot: 9 },
              value: [accountResult().result.value, null],
            },
          };
        }),
    });
    const multi = await rpc.getMultipleAccounts([ACCOUNT, OWNER]);
    await rpc.ping();
    expect(multi.slot).toBe(9n);
    expect(multi.accounts[0]?.lamports).toBe(10n);
    expect(multi.accounts[1]).toBeNull();
    expect(methods).toEqual(['getMultipleAccounts', 'getSlot']);
  });

  it('returns null when the account is missing', async () => {
    const rpc = createReadOnlyRpc(testConfig(), {
      clock: fakeClock(),
      createHttpTransport: () =>
        asTransport(async () => ({
          jsonrpc: '2.0',
          id: '1',
          result: { context: { slot: 1 }, value: null },
        })),
    });
    await expect(rpc.getAccountInfo(ACCOUNT)).resolves.toBeNull();
  });

  it('stops retrying when the caller aborts', async () => {
    const abort = new AbortController();
    const rpc = createReadOnlyRpc(testConfig({ maxAttempts: 4, failoverAfter: 10 }), {
      clock: {
        ...fakeClock(),
        sleep: async () => {
          abort.abort();
        },
      },
      createHttpTransport: () =>
        asTransport(async () => {
          throw new Error('temporary');
        }),
    });
    await expect(rpc.getAccountInfo(ACCOUNT, { abortSignal: abort.signal })).rejects.toBeInstanceOf(
      RpcReadError,
    );
  });

  it('surfaces a non-retryable HTTP 400 without retrying', async () => {
    let calls = 0;
    const rpc = createReadOnlyRpc(testConfig({ maxAttempts: 4, failoverAfter: 10 }), {
      clock: fakeClock(),
      createHttpTransport: () =>
        asTransport(async () => {
          calls += 1;
          throw new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, {
            statusCode: 400,
            headers: new Headers(),
            message: 'bad request',
          });
        }),
    });
    await expect(rpc.getAccountInfo(ACCOUNT)).rejects.toBeInstanceOf(RpcReadError);
    expect(calls).toBe(1);
  });
});
