// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { address, type Address } from '@solana/kit';
import { loadTadpoleConfig } from './config.js';
import { createPoolPipeline, type PoolPipelineOutput } from './poolPipeline.js';
import { createPoolStream } from './poolStream.js';
import { createRecorder, recordRpc } from './record.js';
import { createReadOnlyRpc } from './rpc/client.js';
import { serializeJson, STALE_AFTER_MS } from './metrics.js';
import { createFakeClock, createFakeNetwork } from './streamTestkit.js';
import { createSubscriptionHub } from './subscriptions.js';
import { encodePumpfunAccount, PUMPFUN_PROGRAM_ID } from './venues/pumpfun.js';
import { encodeRaydiumClmmAccount, RAYDIUM_CLMM_PROGRAM_ID } from './venues/raydiumClmm.js';
import { encodeRaydiumCpmmAccount, RAYDIUM_CPMM_PROGRAM_ID } from './venues/raydiumCpmm.js';
import { createVenueRegistry } from './venues/registry.js';
import { encodeMintAccount, encodeTokenAccount, TOKEN_PROGRAM_ID } from './venues/spl.js';
import { BASE_MINT, BASE_VAULT, POOL, QUOTE_MINT, QUOTE_VAULT } from './venues/testkit.js';

export const DEMO_START_MS = 1_700_000_000_000;
export const DEMO_CREATED = '2023-11-14T22:13:20.000Z';
export const DEMO_TADPOLE_VERSION = '1.2.0';
export const DEMO_CPMM_POOL = POOL;
export const DEMO_CLMM_POOL = address('4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi');
export const DEMO_PUMP_POOL = address('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin');
export const DEMO_POOLS: readonly Address[] = [DEMO_CPMM_POOL, DEMO_CLMM_POOL, DEMO_PUMP_POOL];
export const DEMO_BASE_MINT = BASE_MINT;

const CLMM_BASE_VAULT = address('6s1xP3hpbAfFoNtUNF8mfHsjr2Bd97JxFJRWLbL6aHuX');
const CLMM_QUOTE_VAULT = address('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB');
const Q64 = 1n << 64n;

export function demoFixturePath(): string {
  return fileURLToPath(new URL('../fixtures/demo.ndjson', import.meta.url));
}

export function demoExpectedPath(): string {
  return fileURLToPath(new URL('../fixtures/demo.expected.ndjson', import.meta.url));
}

function mintAccount(decimals: number) {
  return { owner: TOKEN_PROGRAM_ID, data: encodeMintAccount(decimals) };
}

function vaultAccount(mint: Address, amount: bigint) {
  return {
    owner: TOKEN_PROGRAM_ID,
    data: encodeTokenAccount({ mint, owner: POOL, amount }),
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 80; i += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  for (let i = 0; i < 80; i += 1) {
    if (predicate()) return;
    await new Promise((resolveWait) => setImmediate(resolveWait));
  }
  throw new Error('timed out waiting for demo fixture condition');
}

function seedInitial(network: ReturnType<typeof createFakeNetwork>): void {
  network.slot = 10;
  network.setAccount(BASE_MINT, mintAccount(6));
  network.setAccount(QUOTE_MINT, mintAccount(9));
  network.setAccount(DEMO_CPMM_POOL, {
    owner: RAYDIUM_CPMM_PROGRAM_ID,
    data: encodeRaydiumCpmmAccount({
      token0Vault: BASE_VAULT,
      token1Vault: QUOTE_VAULT,
      token0Mint: BASE_MINT,
      token1Mint: QUOTE_MINT,
    }),
  });
  network.setAccount(BASE_VAULT, vaultAccount(BASE_MINT, 2_000_000n));
  network.setAccount(QUOTE_VAULT, vaultAccount(QUOTE_MINT, 4_000_000_000n));
  network.setAccount(DEMO_CLMM_POOL, {
    owner: RAYDIUM_CLMM_PROGRAM_ID,
    data: encodeRaydiumClmmAccount({
      tokenMint0: BASE_MINT,
      tokenMint1: QUOTE_MINT,
      tokenVault0: CLMM_BASE_VAULT,
      tokenVault1: CLMM_QUOTE_VAULT,
      sqrtPriceX64: 2n * Q64,
    }),
  });
  network.setAccount(CLMM_BASE_VAULT, vaultAccount(BASE_MINT, 1_000_000n));
  network.setAccount(CLMM_QUOTE_VAULT, vaultAccount(QUOTE_MINT, 10_000_000_000n));
  network.setAccount(DEMO_PUMP_POOL, {
    owner: PUMPFUN_PROGRAM_ID,
    data: encodePumpfunAccount({
      virtualTokenReserves: 2_000_000n,
      virtualQuoteReserves: 4_000_000_000n,
      complete: false,
    }),
  });
}

export async function buildDemoRecord(): Promise<string> {
  const clock = createFakeClock(DEMO_START_MS);
  const network = createFakeNetwork();
  seedInitial(network);
  const config = loadTadpoleConfig({
    argv: ['--base-mint', DEMO_BASE_MINT],
    env: {},
    cwd: '/tmp/tadpole-demo-fixture',
    readFile: () => {
      throw new Error('missing');
    },
  });
  const recorder = createRecorder({
    clock,
    tadpoleVersion: DEMO_TADPOLE_VERSION,
    created: DEMO_CREATED,
  });
  const liveRpc = createReadOnlyRpc(config, {
    clock,
    createHttpTransport: (url) => network.createHttpTransport(url),
    createSubscriptionTransport: (url) => network.createSubscriptionTransport(url),
  });
  const rpc = recordRpc(liveRpc, recorder, clock, DEMO_POOLS);
  const hub = createSubscriptionHub({
    rpc,
    clock,
    reconnect: { ...config.reconnect, jitterRatio: 0, initialDelayMs: 10, maxDelayMs: 40 },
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
    candleIntervals: ['1m'],
  });
  const events: PoolPipelineOutput[] = [];
  pipeline.onEvent((event) => {
    events.push(event);
  });

  await pipeline.watch(DEMO_POOLS);
  await waitFor(() => events.filter((event) => !('type' in event)).length >= 3);

  await clock.advance(1_000);
  network.slot = 11;
  network.setAccount(BASE_VAULT, vaultAccount(BASE_MINT, 1_000_000n));
  network.emitAccount(DEMO_CPMM_POOL, 11);
  network.emitAccount(BASE_VAULT, 11);
  network.emitAccount(QUOTE_VAULT, 11);
  network.emitSlot(11);
  await waitFor(() =>
    events.some(
      (event) => !('type' in event) && event.pool === DEMO_CPMM_POOL && event.slot === 11,
    ),
  );

  await clock.advance(500);
  network.setAccount(DEMO_CLMM_POOL, {
    owner: RAYDIUM_CLMM_PROGRAM_ID,
    data: encodeRaydiumClmmAccount({
      tokenMint0: BASE_MINT,
      tokenMint1: QUOTE_MINT,
      tokenVault0: CLMM_BASE_VAULT,
      tokenVault1: CLMM_QUOTE_VAULT,
      sqrtPriceX64: 3n * Q64,
    }),
  });
  network.emitAccount(DEMO_CLMM_POOL, 12);
  network.emitAccount(CLMM_BASE_VAULT, 12);
  network.emitAccount(CLMM_QUOTE_VAULT, 12);
  network.emitSlot(12);
  await waitFor(() =>
    events.some(
      (event) => !('type' in event) && event.pool === DEMO_CLMM_POOL && event.slot === 12,
    ),
  );

  await clock.advance(500);
  network.closeSockets();
  await new Promise((resolveWait) => setImmediate(resolveWait));
  await clock.advance(10);
  await hub.whenReady();
  await waitFor(() => events.some((event) => 'type' in event && event.type === 'gap'));

  await clock.advance(500);
  network.slot = 20;
  network.setAccount(QUOTE_VAULT, vaultAccount(QUOTE_MINT, 5_000_000_000n));
  network.emitAccount(DEMO_CPMM_POOL, 20);
  network.emitAccount(BASE_VAULT, 20);
  network.emitAccount(QUOTE_VAULT, 20);
  network.emitSlot(20);
  await waitFor(() =>
    events.some(
      (event) => !('type' in event) && event.pool === DEMO_CPMM_POOL && event.slot === 20,
    ),
  );

  network.setAccount(DEMO_PUMP_POOL, {
    owner: PUMPFUN_PROGRAM_ID,
    data: encodePumpfunAccount({
      virtualTokenReserves: 2_000_000n,
      virtualQuoteReserves: 4_000_000_000n,
      complete: true,
    }),
  });
  network.emitAccount(DEMO_PUMP_POOL, 21);
  network.emitSlot(21);
  await waitFor(() => events.some((event) => 'type' in event && event.type === 'migrated'));

  await clock.advance(STALE_AFTER_MS + 1);
  await waitFor(() => events.some((event) => 'type' in event && event.type === 'stale'));
  network.slot = 22;
  network.emitAccount(DEMO_CPMM_POOL, 22);
  network.emitAccount(BASE_VAULT, 22);
  network.emitAccount(QUOTE_VAULT, 22);
  network.emitSlot(22);
  await waitFor(() =>
    events.some(
      (event) => !('type' in event) && event.pool === DEMO_CPMM_POOL && event.slot === 22,
    ),
  );

  pipeline.close();
  hub.close();
  rpc.close();
  recorder.close();
  return recorder.toNdjson();
}

export async function buildDemoExpected(recordText: string): Promise<string> {
  const { replayRecordText } = await import('./demo.js');
  const events = await replayRecordText(recordText);
  return events.map((event) => `${JSON.stringify(serializeJson(event))}\n`).join('');
}

export async function writeDemoFixtures(root = process.cwd()): Promise<void> {
  const record = await buildDemoRecord();
  const expected = await buildDemoExpected(record);
  const recordPath = resolve(root, 'fixtures/demo.ndjson');
  const expectedPath = resolve(root, 'fixtures/demo.expected.ndjson');
  mkdirSync(dirname(recordPath), { recursive: true });
  writeFileSync(recordPath, record, 'utf8');
  writeFileSync(expectedPath, expected, 'utf8');
}

const invoked = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (invoked) {
  await writeDemoFixtures();
}
