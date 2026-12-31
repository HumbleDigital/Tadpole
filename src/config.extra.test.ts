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

  it('lets an explicit output format win over the auto default', () => {
    expect(loadTadpoleConfig({ ...missing, argv: ['--format', 'text'] }).outputFormat).toBe('text');
    expect(loadTadpoleConfig({ ...missing, argv: ['--json'] }).outputFormat).toBe('ndjson');
    expect(
      loadTadpoleConfig({ ...missing, env: { TADPOLE_OUTPUT_FORMAT: 'text' } }).outputFormat,
    ).toBe('text');
    expect(
      loadTadpoleConfig({
        ...missing,
        argv: ['--config', 'fmt.json'],
        readFile: () => JSON.stringify({ outputFormat: 'text' }),
      }).outputFormat,
    ).toBe('text');
    expect(loadTadpoleConfig({ ...missing, argv: ['--format', 'auto'] }).outputFormat).toBe('auto');
  });

  it('rejects --json when another explicit format is set', () => {
    expect(() => loadTadpoleConfig({ ...missing, argv: ['--json', '--format', 'text'] })).toThrow(
      ConfigError,
    );
    expect(() => loadTadpoleConfig({ ...missing, argv: ['--format', 'text', '--json'] })).toThrow(
      /--json conflicts/,
    );
    expect(() =>
      loadTadpoleConfig({ ...missing, argv: ['--json', '--output-format', 'text'] }),
    ).toThrow(/--json conflicts/);
    expect(() => loadTadpoleConfig({ ...missing, argv: ['--json', '--format', 'auto'] })).toThrow(
      /--json conflicts/,
    );
  });

  it('accepts --json when the explicit format is ndjson', () => {
    expect(
      loadTadpoleConfig({ ...missing, argv: ['--json', '--format', 'ndjson'] }).outputFormat,
    ).toBe('ndjson');
    expect(
      loadTadpoleConfig({ ...missing, argv: ['--format', 'ndjson', '--json'] }).outputFormat,
    ).toBe('ndjson');
    expect(
      loadTadpoleConfig({ ...missing, argv: ['--json', '--output-format', 'ndjson'] }).outputFormat,
    ).toBe('ndjson');
    expect(
      loadTadpoleConfig({ ...missing, argv: ['--output-format', 'ndjson', '--json'] }).outputFormat,
    ).toBe('ndjson');
  });

  it('parses comma-separated pool and interval lists and rejects empty entries', () => {
    const poolA = 'So11111111111111111111111111111111111111112';
    const poolB = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const config = loadTadpoleConfig({
      ...missing,
      env: {
        TADPOLE_POOLS: ` ${poolA} , ${poolB} `,
        TADPOLE_CANDLE_INTERVALS: ' 1m, 5m ',
      },
    });
    expect(config.pools).toEqual([poolA, poolB]);
    expect(config.candleIntervals).toEqual(['1m', '5m']);

    expect(() =>
      loadTadpoleConfig({ ...missing, env: { TADPOLE_POOLS: `${poolA},,${poolB}` } }),
    ).toThrow(/empty entries/);
    expect(() =>
      loadTadpoleConfig({ ...missing, env: { TADPOLE_CANDLE_INTERVALS: '1m,' } }),
    ).toThrow(/empty entries/);
    expect(() =>
      loadTadpoleConfig({
        ...missing,
        argv: ['--config', 'lists.json'],
        readFile: () => JSON.stringify({ pools: [poolA, ''] }),
      }),
    ).toThrow(/empty entries/);
  });

  it('loads the settle window from CLI, env, and the config file', () => {
    expect(loadTadpoleConfig({ ...missing, argv: ['--settle-ms', '250'] }).settleMs).toBe(250);
    expect(loadTadpoleConfig({ ...missing, env: { TADPOLE_SETTLE_MS: '0' } }).settleMs).toBe(0);
    expect(
      loadTadpoleConfig({
        ...missing,
        argv: ['--config', 'settle.json'],
        readFile: () => JSON.stringify({ settleMs: 350 }),
      }).settleMs,
    ).toBe(350);
    expect(
      loadTadpoleConfig({
        ...missing,
        argv: ['--settle-ms', '200'],
        env: { TADPOLE_SETTLE_MS: '300' },
        readFile: () => JSON.stringify({ settleMs: 350 }),
      }).settleMs,
    ).toBe(200);
  });
});
