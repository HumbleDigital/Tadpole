// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

export type TimerHandle = ReturnType<typeof setTimeout> | number;

export type Clock = {
  now(): number;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  random(): number;
  setTimeout(handler: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
};

export const systemClock: Clock = {
  now() {
    return Date.now();
  },
  random() {
    return Math.random();
  },
  sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = (): void => {
        clearTimeout(timer);
        reject(signal?.reason instanceof Error ? signal.reason : new Error('Aborted'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  },
  setTimeout(handler, ms) {
    return setTimeout(handler, ms);
  },
  clearTimeout(handle) {
    clearTimeout(handle);
  },
};
