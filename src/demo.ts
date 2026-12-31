// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { readFileSync } from 'node:fs';
import type { Address } from '@solana/kit';
import { loadTadpoleConfig, type TadpoleConfig } from './config.js';
import { DEMO_BASE_MINT, DEMO_POOLS, DEMO_START_MS, demoFixturePath } from './demoFixture.js';
import { serializeJson, STALE_AFTER_MS } from './metrics.js';
import { createPoolPipeline, type PoolPipelineOutput } from './poolPipeline.js';
import { createPoolStream } from './poolStream.js';
import { parseRecordText, RecordError } from './record.js';
import { createReplayTransport, loadRecordFile } from './replay.js';
import { createReadOnlyRpc } from './rpc/client.js';
import { createSubscriptionHub } from './subscriptions.js';
import type { RecordEvent, RecordFile } from './types.js';
import { createVenueRegistry } from './venues/registry.js';
import { createVirtualClock, type VirtualClock } from './virtualClock.js';

export type DemoOutput = (event: PoolPipelineOutput) => void;

export type RunDemoOptions = {
  readonly output?: DemoOutput;
  readonly recordPath?: string;
  readonly recordText?: string;
  readonly abortSignal?: AbortSignal;
};

export type DemoResult = {
  readonly events: readonly PoolPipelineOutput[];
  readonly ndjson: string;
};

export type ReplayWatchOptions = {
  readonly recordPath?: string;
  readonly recordText?: string;
  readonly pools?: readonly Address[];
  readonly config?: TadpoleConfig;
  readonly output?: DemoOutput;
  readonly clockStartMs?: number;
  readonly abortSignal?: AbortSignal;
};

async function settle(): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setImmediate(resolve));
}

async function waitFor(
  predicate: () => boolean,
  label: string,
  abortSignal?: AbortSignal,
): Promise<void> {
  for (let i = 0; i < 80; i += 1) {
    if (abortSignal?.aborted || predicate()) return;
    await Promise.resolve();
  }
  for (let i = 0; i < 80; i += 1) {
    if (abortSignal?.aborted || predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  if (abortSignal?.aborted) return;
  throw new RecordError(`Replay timed out waiting for ${label}`);
}

function demoConfig(): TadpoleConfig {
  return loadTadpoleConfig({
    argv: ['--base-mint', DEMO_BASE_MINT],
    env: {},
    cwd: '/tmp/tadpole-demo',
    readFile: () => {
      throw new Error('missing');
    },
  });
}

function firstTsMs(record: RecordFile, fallback: number): number {
  const first = record.events[0];
  return first?.tsMs ?? fallback;
}

function reconnectDelayMs(config: TadpoleConfig): number {
  const exp = config.reconnect.initialDelayMs;
  const jitterSpan = exp * config.reconnect.jitterRatio;
  return Math.max(0, Math.round(exp - jitterSpan));
}

async function playEvent(
  event: RecordEvent,
  replay: ReturnType<typeof createReplayTransport>,
  clock: VirtualClock,
): Promise<void> {
  if (event.tsMs > clock.now()) {
    await clock.advanceTo(event.tsMs);
  }
  if (event.type === 'snapshot' || event.type === 'closed' || event.type === 'migrated') {
    return;
  }
  if (event.type === 'accountUpdate') {
    replay.emitAccountUpdate(event);
    replay.emitSlot(event.slot);
    await settle();
    return;
  }
  if (event.type === 'slot') {
    replay.emitSlot(event.slot);
    await settle();
    return;
  }
  if (event.type === 'disconnect') {
    replay.disconnect(event.reason);
    await settle();
    return;
  }
  if (event.type === 'reconnect' || event.type === 'providerSwitch') {
    await settle();
  }
}

export async function replayWatch(options: ReplayWatchOptions): Promise<DemoResult> {
  const record =
    options.recordText !== undefined
      ? parseRecordText(options.recordText)
      : loadRecordFile(options.recordPath ?? demoFixturePath());
  const config = options.config ?? demoConfig();
  const pools = options.pools ?? (config.pools.length > 0 ? config.pools : DEMO_POOLS);
  const clock = createVirtualClock(options.clockStartMs ?? firstTsMs(record, DEMO_START_MS));
  const replay = createReplayTransport(record, clock);
  const rpc = createReadOnlyRpc(config, {
    clock,
    createHttpTransport: (url) => replay.createHttpTransport(url),
    createSubscriptionTransport: (url) => replay.createSubscriptionTransport(url),
  });
  const hub = createSubscriptionHub({
    rpc,
    clock,
    reconnect: config.reconnect,
    subscriptionLimit: config.subscriptionLimit,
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
    candleIntervals: config.candleIntervals,
  });
  const events: PoolPipelineOutput[] = [];
  const emit = (event: PoolPipelineOutput): void => {
    events.push(event);
    options.output?.(event);
  };
  pipeline.onEvent(emit);

  const stopped = (): boolean => Boolean(options.abortSignal?.aborted);

  try {
    await pipeline.watch(pools);
    if (!stopped()) {
      await waitFor(
        () => events.some((event) => !('type' in event)),
        'initial ticks',
        options.abortSignal,
      );
    }
    for (let index = 0; index < record.events.length; index += 1) {
      if (stopped()) break;
      const event = record.events[index];
      if (!event) continue;
      const remaining = record.events.slice(index + 1);
      if (
        event.type === 'disconnect' &&
        !remaining.some((entry) => entry.type === 'reconnect' || entry.type === 'snapshot')
      ) {
        continue;
      }
      await playEvent(event, replay, clock);
      if (stopped()) break;
      if (event.type === 'disconnect') {
        await clock.advance(reconnectDelayMs(config) + 1);
        await hub.whenReady();
        await settle();
      }
    }
    if (!stopped()) {
      await clock.advance(STALE_AFTER_MS + 1);
      await settle();
    }
  } finally {
    pipeline.close();
    hub.close();
    rpc.close();
    replay.close();
  }

  const ndjson = events.map((event) => `${JSON.stringify(serializeJson(event))}\n`).join('');
  return { events, ndjson };
}

export async function replayRecordText(recordText: string): Promise<readonly PoolPipelineOutput[]> {
  const result = await replayWatch({ recordText });
  return result.events;
}

export async function runDemo(options: RunDemoOptions = {}): Promise<DemoResult> {
  const recordText =
    options.recordText ?? readFileSync(options.recordPath ?? demoFixturePath(), 'utf8');
  return replayWatch({
    recordText,
    pools: DEMO_POOLS,
    config: demoConfig(),
    clockStartMs: DEMO_START_MS,
    ...(options.output ? { output: options.output } : {}),
    ...(options.abortSignal ? { abortSignal: options.abortSignal } : {}),
  });
}

export { RecordError };
export type { PoolPipelineOutput };
