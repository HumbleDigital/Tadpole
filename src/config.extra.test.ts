// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { ConfigError, loadTadpoleConfig } from './config.js';

const missing = {
  argv: [] as string[],
  env: {} as NodeJS.Dict<string>,
  cwd: '/tmp',
  readFile: () => {
    throw new Error('missing');
  },
};

describe('config validation extras', () => {
  it('loads an optional default config file when present', () => {
    const config = loadTadpoleConfig({
      ...missing,
      readFile: (path) => {
        if (path.endsWith('tadpole.config.json')) {
          return JSON.stringify({
            commitment: 'processed',
            reconnect: { maxAttempts: 2, initialDelayMs: 10, maxDelayMs: 20, jitterRatio: 0 },
          });
        }
        throw new Error('missing');
      },
    });
    expect(config.commitment).toBe('processed');
    expect(config.reconnect.maxAttempts).toBe(2);
    expect(config.configPath).toContain('tadpole.config.json');
  });

  it('rejects config files that try to set RPC URLs', () => {
    expect(() =>
      loadTadpoleConfig({
        ...missing,
        argv: ['--config', 'secret.json'],
        readFile: () => JSON.stringify({ rpcUrl: 'https://example' }),
      }),
    ).toThrow(ConfigError);
  });

  it('rejects invalid commitment, log level, output, and candle intervals', () => {
    expect(() => loadTadpoleConfig({ ...missing, argv: ['--commitment', 'rooted'] })).toThrow(
      /commitment/,
    );
    expect(() => loadTadpoleConfig({ ...missing, argv: ['--log-level', 'verbose'] })).toThrow(
      /log level/,
    );
    expect(() => loadTadpoleConfig({ ...missing, argv: ['--output-format', 'yaml'] })).toThrow(
      /output format/,
    );
    expect(() => loadTadpoleConfig({ ...missing, argv: ['--candle-interval', 'week'] })).toThrow(
      /candle interval/,
    );
  });

  it('accepts repeated pool flags and equals-style values', () => {
    const pool = 'So11111111111111111111111111111111111111112';
    const config = loadTadpoleConfig({
      ...missing,
      argv: [`--pool=${pool}`, '--output-format=text', '--log-level=error'],
    });
    expect(config.pools).toEqual([pool]);
    expect(config.outputFormat).toBe('text');
    expect(config.logLevel).toBe('error');
  });
});
