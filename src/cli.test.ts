// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli, type CliWriter } from './cli.js';
import { demoExpectedPath, demoFixturePath, DEMO_BASE_MINT, DEMO_POOLS } from './demoFixture.js';
import { createFakeNetwork } from './streamTestkit.js';
import { encodeRaydiumCpmmAccount, RAYDIUM_CPMM_PROGRAM_ID } from './venues/raydiumCpmm.js';
import { encodeMintAccount, encodeTokenAccount, TOKEN_PROGRAM_ID } from './venues/spl.js';
import { BASE_MINT, BASE_VAULT, POOL, QUOTE_MINT, QUOTE_VAULT } from './venues/testkit.js';

function capture(isTTY = false): { writer: CliWriter; text: () => string } {
  let text = '';
  return {
    writer: {
      isTTY,
      write(chunk: string) {
        text += chunk;
      },
    },
    text: () => text,
  };
}

function seededNetwork() {
  const network = createFakeNetwork();
  network.setAccount(BASE_MINT, { owner: TOKEN_PROGRAM_ID, data: encodeMintAccount(6) });
  network.setAccount(QUOTE_MINT, { owner: TOKEN_PROGRAM_ID, data: encodeMintAccount(9) });
  network.setAccount(POOL, {
    owner: RAYDIUM_CPMM_PROGRAM_ID,
    data: encodeRaydiumCpmmAccount({
      token0Vault: BASE_VAULT,
      token1Vault: QUOTE_VAULT,
      token0Mint: BASE_MINT,
      token1Mint: QUOTE_MINT,
    }),
  });
  network.setAccount(BASE_VAULT, {
    owner: TOKEN_PROGRAM_ID,
    data: encodeTokenAccount({ mint: BASE_MINT, owner: POOL, amount: 2_000_000n }),
  });
  network.setAccount(QUOTE_VAULT, {
    owner: TOKEN_PROGRAM_ID,
    data: encodeTokenAccount({ mint: QUOTE_MINT, owner: POOL, amount: 4_000_000_000n }),
  });
  return network;
}

function rpcDeps(network: ReturnType<typeof createFakeNetwork>) {
  return {
    createHttpTransport: (url: string) => network.createHttpTransport(url),
    createSubscriptionTransport: (url: string) => network.createSubscriptionTransport(url),
  };
}

describe('runCli', () => {
  it('prints subcommand help and exits 0', async () => {
    const stdout = capture();
    const code = await runCli({
      argv: ['watch', '--help'],
      stdout: stdout.writer,
      stderr: capture().writer,
      env: {},
    });
    expect(code).toBe(0);
    expect(stdout.text()).toContain('Usage: tadpole watch <pool...>');
    expect(stdout.text()).not.toContain('Commands:');
  });

  it('exits 2 for usage errors and --json conflicts', async () => {
    const stderr = capture();
    expect(await runCli({ argv: [], stderr: stderr.writer, env: {} })).toBe(2);
    expect(
      await runCli({
        argv: ['demo', '--json', '--format', 'text'],
        stderr: stderr.writer,
        env: {},
      }),
    ).toBe(2);
    expect(stderr.text()).toMatch(/--json conflicts/);
  });

  it('resolves auto format from TTY and lets an explicit format win', async () => {
    const piped = capture(false);
    const tty = capture(true);
    const forced = capture(false);
    expect(
      await runCli({
        argv: ['demo'],
        stdout: piped.writer,
        stderr: capture().writer,
        env: {},
      }),
    ).toBe(0);
    expect(piped.text().trim().startsWith('{')).toBe(true);

    expect(
      await runCli({
        argv: ['demo'],
        stdout: tty.writer,
        stderr: capture().writer,
        env: {},
      }),
    ).toBe(0);
    expect(tty.text()).toContain('pool=');
    expect(tty.text().trim().startsWith('{')).toBe(false);

    expect(
      await runCli({
        argv: ['demo', '--format', 'text'],
        stdout: forced.writer,
        stderr: capture().writer,
        env: {},
      }),
    ).toBe(0);
    expect(forced.text()).toContain('venue=');
  });

  it('replays the demo fixture to the golden NDJSON stream', async () => {
    const stdout = capture(false);
    const started = Date.now();
    const code = await runCli({
      argv: ['demo', '--json'],
      stdout: stdout.writer,
      stderr: capture().writer,
      env: {},
    });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(code).toBe(0);
    expect(stdout.text()).toBe(readFileSync(demoExpectedPath(), 'utf8'));
  });

  it('replays a record file through watch --replay', async () => {
    const stdout = capture(false);
    const code = await runCli({
      argv: [
        'watch',
        ...DEMO_POOLS,
        '--replay',
        demoFixturePath(),
        '--base-mint',
        DEMO_BASE_MINT,
        '--json',
      ],
      stdout: stdout.writer,
      stderr: capture().writer,
      env: {},
    });
    expect(code).toBe(0);
    expect(stdout.text()).toBe(readFileSync(demoExpectedPath(), 'utf8'));
  });

  it('exits 4 for a missing or invalid record file', async () => {
    const missing = await runCli({
      argv: ['watch', '--replay', '/tmp/tadpole-missing-record.ndjson', '--json'],
      stdout: capture().writer,
      stderr: capture().writer,
      env: {},
    });
    expect(missing).toBe(4);

    const dir = mkdtempSync(join(tmpdir(), 'tadpole-cli-'));
    const bad = join(dir, 'bad.ndjson');
    writeFileSync(bad, 'not-json\n', 'utf8');
    const invalid = await runCli({
      argv: ['watch', '--replay', bad, '--json'],
      stdout: capture().writer,
      stderr: capture().writer,
      env: {},
    });
    expect(invalid).toBe(4);
  });

  it('decodes and snapshots a pool through injected RPC', async () => {
    const network = seededNetwork();
    const decodeOut = capture(false);
    const decodeCode = await runCli({
      argv: ['decode', POOL, '--json'],
      stdout: decodeOut.writer,
      stderr: capture().writer,
      env: {},
      rpcDeps: rpcDeps(network),
    });
    expect(decodeCode).toBe(0);
    const decoded = JSON.parse(decodeOut.text()) as { venue: string; priceQuotePerBase: number };
    expect(decoded.venue).toBe('raydium-cpmm');
    expect(decoded.priceQuotePerBase).toBe(2);

    const snapOut = capture(false);
    const snapCode = await runCli({
      argv: ['snapshot', POOL, '--json'],
      stdout: snapOut.writer,
      stderr: capture().writer,
      env: {},
      rpcDeps: rpcDeps(network),
    });
    expect(snapCode).toBe(0);
    const tick = JSON.parse(snapOut.text().trim().split('\n')[0] ?? '{}') as {
      pool: string;
      health: string;
    };
    expect(tick.pool).toBe(POOL);
    expect(tick.health).toBe('fresh');
  });

  it('inspects an account and exits 3 when RPC fails', async () => {
    const network = seededNetwork();
    const stdout = capture(false);
    const code = await runCli({
      argv: ['inspect', POOL, '--json'],
      stdout: stdout.writer,
      stderr: capture().writer,
      env: {},
      rpcDeps: rpcDeps(network),
    });
    expect(code).toBe(0);
    const inspected = JSON.parse(stdout.text()) as { decode: { venue: string } | null };
    expect(inspected.decode?.venue).toBe('raydium-cpmm');

    const failed = await runCli({
      argv: ['inspect', POOL, '--json'],
      stdout: capture().writer,
      stderr: capture().writer,
      env: {
        TADPOLE_RPC_URL: 'https://primary.example',
        TADPOLE_RECONNECT_MAX_ATTEMPTS: '1',
      },
      rpcDeps: {
        createHttpTransport: () => {
          return (async () => {
            throw new Error('rpc down');
          }) as never;
        },
      },
    });
    expect(failed).toBe(3);
  });

  it('records a live watch session and writes a tadpole-record file', async () => {
    const network = seededNetwork();
    const dir = mkdtempSync(join(tmpdir(), 'tadpole-record-'));
    const recordPath = join(dir, 'session.ndjson');
    const controller = new AbortController();
    const stdout = capture(false);
    const pending = runCli({
      argv: ['watch', POOL, '--record', recordPath, '--json'],
      stdout: stdout.writer,
      stderr: capture().writer,
      env: {},
      rpcDeps: rpcDeps(network),
      abortSignal: controller.signal,
    });
    const started = Date.now();
    while (!stdout.text().includes('"pool"') && Date.now() - started < 2_000) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    controller.abort();
    expect(await pending).toBe(0);
    const recorded = readFileSync(recordPath, 'utf8');
    expect(recorded).toContain('"format":"tadpole-record"');
    expect(recorded).toContain('"type":"snapshot"');
  });

  it('discovers pools with a mocked client and exits 2 without a key', async () => {
    const missing = await runCli({
      argv: ['discover', BASE_MINT, '--json'],
      stdout: capture().writer,
      stderr: capture().writer,
      env: {},
    });
    expect(missing).toBe(2);

    const stdout = capture(false);
    const code = await runCli({
      argv: ['discover', BASE_MINT, '--json'],
      stdout: stdout.writer,
      stderr: capture().writer,
      env: { SOLANATRACKER_DATA_API_KEY: 'test-key' },
      discoverClient: {
        async getTokenInfo() {
          return {
            pools: [{ poolId: POOL, market: 'raydium-cpmm', quoteToken: QUOTE_MINT }],
          };
        },
      },
    });
    expect(code).toBe(0);
    const body = JSON.parse(stdout.text()) as { pools: Array<{ pool: string }> };
    expect(body.pools[0]?.pool).toBe(POOL);
  });
});
