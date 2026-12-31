// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { computeBackoffMs, parseRetryAfterMs } from './backoff.js';

describe('computeBackoffMs', () => {
  it('caps exponential growth and keeps jitter inside the configured band', () => {
    const low = computeBackoffMs({
      attempt: 8,
      initialDelayMs: 100,
      maxDelayMs: 400,
      jitterRatio: 0.2,
      random: 0,
    });
    const high = computeBackoffMs({
      attempt: 8,
      initialDelayMs: 100,
      maxDelayMs: 400,
      jitterRatio: 0.2,
      random: 1,
    });
    expect(low).toBe(320);
    expect(high).toBe(480);
    expect(low).toBeGreaterThanOrEqual(0);
    expect(high).toBeLessThanOrEqual(480);
  });
});

describe('parseRetryAfterMs', () => {
  it('parses delta seconds and HTTP dates', () => {
    expect(parseRetryAfterMs('2', 0)).toBe(2000);
    expect(
      parseRetryAfterMs(
        'Wed, 21 Oct 2015 07:28:00 GMT',
        Date.parse('Wed, 21 Oct 2015 07:27:58 GMT'),
      ),
    ).toBe(2000);
    expect(parseRetryAfterMs(null, 0)).toBeUndefined();
  });
});
