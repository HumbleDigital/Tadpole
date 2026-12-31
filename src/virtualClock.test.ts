// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { createVirtualClock } from './virtualClock.js';

describe('createVirtualClock', () => {
  it('advances time, fires timers, and resolves sleeps in order', async () => {
    const clock = createVirtualClock(1_000);
    const seen: string[] = [];
    clock.setTimeout(() => {
      seen.push('timer');
    }, 10);
    const slept = clock.sleep(20).then(() => {
      seen.push('sleep');
    });
    expect(clock.now()).toBe(1_000);
    await clock.advance(20);
    await slept;
    expect(clock.now()).toBe(1_020);
    expect(seen).toEqual(['timer', 'sleep']);
    expect(clock.random()).toBe(0);
  });

  it('clears timers and rejects aborted sleeps', async () => {
    const clock = createVirtualClock(5);
    let fired = false;
    const handle = clock.setTimeout(() => {
      fired = true;
    }, 10);
    clock.clearTimeout(handle);
    await clock.advance(10);
    expect(fired).toBe(false);

    const abort = new AbortController();
    const pending = clock.sleep(50, abort.signal);
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(clock.sleep(1, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(clock.pendingTimerCount()).toBe(0);
  });
});
