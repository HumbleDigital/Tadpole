// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import type { TadpoleConfig } from './config.js';
import { createPoolMetrics } from './metrics.js';
import { createPoolPipeline, type PoolPipelineOutput } from './poolPipeline.js';
import { createPoolStream } from './poolStream.js';
import { createRecorder, recordRpc, type Recorder } from './record.js';
import { createReadOnlyRpc, type ReadOnlyRpc, type ReadOnlyRpcDeps } from './rpc/client.js';
import { systemClock, type Clock } from './rpc/clock.js';
import { installShutdownSignals } from './shutdown.js';
import { createSubscriptionHub } from './subscriptions.js';
import type { PoolSnapshotEvent } from './types.js';
import { createVenueRegistry } from './venues/registry.js';
import { TADPOLE_VERSION } from './version.js';
import { decodePoolAccount } from './decodePool.js';
import { relatedPoolAccounts } from './venues/related.js';
import { VenueError } from './venues/errors.js';

export type RuntimeIo = {
  readonly emit: (event: PoolPipelineOutput) => void;
  readonly clock?: Clock;
  readonly rpcDeps?: ReadOnlyRpcDeps;
};

function orientationOf(config: TadpoleConfig) {
  return {
    ...(config.baseMint ? { baseMint: config.baseMint } : {}),
    ...(config.quoteMint ? { quoteMint: config.quoteMint } : {}),
  };
}

export async function runSnapshot(
  config: TadpoleConfig,
  pool: Address,
  io: RuntimeIo,
): Promise<void> {
  const clock = io.clock ?? systemClock;
  const rpc = createReadOnlyRpc(config, io.rpcDeps);
  try {
    const info = await rpc.getAccountInfo(pool);
    if (!info) {
      throw new VenueError('missingAccount', `Pool account ${pool} was not found`, { pool });
    }
    relatedPoolAccounts(info.owner, info.data);
    const decoded = await decodePoolAccount({
      rpc,
      registry: createVenueRegistry(),
      pool,
      owner: info.owner,
      data: info.data,
      slot: Number(info.slot),
      orientation: orientationOf(config),
    });
    const snapshot: PoolSnapshotEvent = {
      type: 'snapshot',
      version: 1,
      pool,
      venue: decoded.json.venue,
      slot: Number(info.slot),
      tsMs: clock.now(),
      decode: decoded.decode,
    };
    const metrics = createPoolMetrics({
      clock,
      candleIntervals: config.candleIntervals,
    });
    const result = metrics.applySnapshot(snapshot);
    if (result.tick) io.emit(result.tick);
    for (const candle of result.candles) {
      io.emit(candle);
    }
    if (!result.tick && decoded.decode.complete) {
      io.emit({
        type: 'migrated',
        version: 1,
        pool,
        venue: decoded.json.venue,
        slot: Number(info.slot),
        tsMs: clock.now(),
        fromPool: pool,
        toPool: null,
      });
    }
  } finally {
    rpc.close();
  }
}

export async function runLiveWatch(
  config: TadpoleConfig,
  pools: readonly Address[],
  io: RuntimeIo & {
    readonly recordPath?: string;
    readonly abortSignal?: AbortSignal;
  },
): Promise<void> {
  const clock = io.clock ?? systemClock;
  let rpc: ReadOnlyRpc = createReadOnlyRpc(config, io.rpcDeps);
  let recorder: Recorder | undefined;
  if (io.recordPath) {
    recorder = createRecorder({
      clock,
      tadpoleVersion: TADPOLE_VERSION,
      path: io.recordPath,
    });
    rpc = recordRpc(rpc, recorder, clock, pools);
  }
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
  pipeline.onEvent(io.emit);

  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    pipeline.close();
    hub.close();
    rpc.close();
    recorder?.close();
  };

  let resolveRun: (() => void) | undefined;
  const runDone = new Promise<void>((resolve) => {
    resolveRun = resolve;
  });
  const finish = (): void => {
    close();
    resolveRun?.();
  };
  const uninstallSignals = installShutdownSignals(finish);
  if (io.abortSignal) {
    if (io.abortSignal.aborted) {
      finish();
    } else {
      io.abortSignal.addEventListener('abort', finish, { once: true });
    }
  }

  try {
    if (!closed) {
      await pipeline.watch(pools);
    }
    if (!closed) {
      await runDone;
    }
  } finally {
    uninstallSignals();
    if (io.abortSignal) {
      io.abortSignal.removeEventListener('abort', finish);
    }
    close();
    resolveRun?.();
  }
}
