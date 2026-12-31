// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Clock, TimerHandle } from './rpc/clock.js';

type Timer = {
  readonly id: number;
  readonly at: number;
  readonly handler: () => void;
};

type SleepWaiter = {
  readonly at: number;
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
  readonly signal: AbortSignal | undefined;
  readonly onAbort: (() => void) | undefined;
};

export type VirtualClock = Clock & {
  advance(ms: number): Promise<void>;
  advanceTo(tsMs: number): Promise<void>;
  pendingTimerCount(): number;
};

function abortError(): Error {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

export function createVirtualClock(startMs = 1_000): VirtualClock {
  let now = startMs;
  let nextId = 1;
  const timers = new Map<number, Timer>();
  const sleeps: SleepWaiter[] = [];

  return {
    now: () => now,
    random: () => 0,
    pendingTimerCount() {
      return timers.size + sleeps.length;
    },
    setTimeout(handler, ms) {
      const id = nextId;
      nextId += 1;
      timers.set(id, { id, at: now + Math.max(0, ms), handler });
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
      return new Promise((resolve, reject) => {
        const onAbort = (): void => {
          const index = sleeps.findIndex((entry) => entry.resolve === resolve);
          if (index >= 0) sleeps.splice(index, 1);
          reject(abortError());
        };
        const waiter: SleepWaiter = {
          at: now + Math.max(0, ms),
          resolve,
          reject,
          signal,
          onAbort: signal ? onAbort : undefined,
        };
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
        }
        sleeps.push(waiter);
      });
    },
    async advance(ms) {
      await this.advanceTo(now + Math.max(0, ms));
    },
    async advanceTo(tsMs) {
      const target = Math.max(now, tsMs);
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
          if (waiter.signal && waiter.onAbort) {
            waiter.signal.removeEventListener('abort', waiter.onAbort);
          }
          waiter.resolve();
        }
        await flush();
      }
      now = target;
      await flush();
    },
  };
}
