// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_RPC_URL, loadTadpoleConfig } from './config.js';

const POOL = 'So11111111111111111111111111111111111111112';
const BASE = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const QUOTE = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

describe('loadTadpoleConfig', () => {
  it('uses defaults when no input is supplied', () => {
    const config = loadTadpoleConfig({
      argv: [],
      env: {},
      cwd: '/tmp',
      readFile: () => {
        throw new Error('missing');
      },
    });
    expect(config.commitment).toBe('confirmed');
    expect(config.rpc.primaryUrl).toBe(DEFAULT_RPC_URL);
    expect(config.rpc.fallbackUrl).toBeUndefined();
    expect(config.subscriptionLimit).toBe(32);
    expect(config.settleMs).toBe(400);
    expect(config.outputFormat).toBe('auto');
    expect(config.candleIntervals).toEqual(['1m']);
  });

  it('applies CLI over env over file over defaults', () => {
    const files = new Map<string, string>([
      [
        '/tmp/custom.json',
        JSON.stringify({
          pools: [POOL],
          commitment: 'processed',
          subscriptionLimit: 8,
          logLevel: 'warn',
          outputFormat: 'text',
          candleIntervals: ['5m'],
        }),
      ],
    ]);
    const config = loadTadpoleConfig({
      argv: [
        '--config',
        '/tmp/custom.json',
        '--commitment',
        'finalized',
        '--subscription-limit',
        '4',
      ],
      env: {
        TADPOLE_COMMITMENT: 'confirmed',
        TADPOLE_SUBSCRIPTION_LIMIT: '16',
        TADPOLE_LOG_LEVEL: 'debug',
        TADPOLE_BASE_MINT: BASE,
        TADPOLE_QUOTE_MINT: QUOTE,
      },
      cwd: '/tmp',
      readFile: (path) => {
        const contents = files.get(path);
        if (!contents) throw new Error('missing');
        return contents;
      },
    });
    expect(config.commitment).toBe('finalized');
    expect(config.subscriptionLimit).toBe(4);
    expect(config.logLevel).toBe('debug');
    expect(config.outputFormat).toBe('text');
    expect(config.candleIntervals).toEqual(['5m']);
    expect(config.baseMint).toBe(BASE);
    expect(config.quoteMint).toBe(QUOTE);
    expect(config.pools).toEqual([POOL]);
  });

  it('reads custom RPC URLs only from env', () => {
    const config = loadTadpoleConfig({
      argv: [],
      env: {
        TADPOLE_RPC_URL: 'https://primary.example/rpc',
        TADPOLE_RPC_FALLBACK_URL: 'https://fallback.example/rpc',
      },
      cwd: '/tmp',
      readFile: () => {
        throw new Error('missing');
      },
    });
    expect(config.rpc.primaryUrl).toBe('https://primary.example/rpc');
    expect(config.rpc.fallbackUrl).toBe('https://fallback.example/rpc');
  });

  it('rejects invalid addresses, URLs, and limits at startup', () => {
    const base = {
      argv: [] as string[],
      env: {} as NodeJS.Dict<string>,
      cwd: '/tmp',
      readFile: () => {
        throw new Error('missing');
      },
    };
    expect(() => loadTadpoleConfig({ ...base, argv: ['--pool', 'not-an-address'] })).toThrow(
      ConfigError,
    );
    expect(() =>
      loadTadpoleConfig({ ...base, env: { TADPOLE_RPC_URL: 'ftp://rpc.example' } }),
    ).toThrow(/http or https/);
    expect(() => loadTadpoleConfig({ ...base, argv: ['--subscription-limit', '0'] })).toThrow(
      /positive integer/,
    );
    expect(() => loadTadpoleConfig({ ...base, argv: ['--settle-ms', '-1'] })).toThrow(
      /non-negative integer/,
    );
    expect(() => loadTadpoleConfig({ ...base, env: { TADPOLE_SETTLE_MS: '5001' } })).toThrow(
      /<= 5000/,
    );
    expect(() => loadTadpoleConfig({ ...base, argv: ['--rpc-url', 'https://x'] })).toThrow(
      /environment variables/,
    );
  });

  it('does not leak URL credentials in validation errors', () => {
    try {
      loadTadpoleConfig({
        argv: [],
        env: { TADPOLE_RPC_URL: 'ftp://user:hunter2@rpc.example/?api_key=abcd' },
        cwd: '/tmp',
        readFile: () => {
          throw new Error('missing');
        },
      });
      throw new Error('expected ConfigError');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toContain('hunter2');
      expect(message).not.toContain('abcd');
      expect(error).toBeInstanceOf(ConfigError);
    }
  });
});
