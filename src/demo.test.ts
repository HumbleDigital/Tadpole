// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { serializeJson } from './metrics.js';
import { replayWatch, runDemo } from './demo.js';
import { buildDemoRecord, demoExpectedPath, demoFixturePath, DEMO_POOLS } from './demoFixture.js';
import { parseRecordText, RecordError } from './record.js';
import { loadRecordFile } from './replay.js';
import type { PoolPipelineOutput } from './poolPipeline.js';
import type { PoolTick } from './types.js';

function isTick(event: PoolPipelineOutput): event is PoolTick {
  return !('type' in event);
}

describe('demo replay', () => {
  it('replays the bundled fixture to the golden NDJSON stream offline', async () => {
    const started = Date.now();
    const result = await runDemo();
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(5_000);
    const expected = readFileSync(demoExpectedPath(), 'utf8');
    expect(result.ndjson).toBe(expected);
    expect(result.events.some(isTick)).toBe(true);
    expect(result.events.some((event) => 'type' in event && event.type === 'candle')).toBe(true);
    expect(result.events.some((event) => 'type' in event && event.type === 'stale')).toBe(true);
    expect(result.events.some((event) => 'type' in event && event.type === 'migrated')).toBe(true);
    expect(result.events.some((event) => 'type' in event && event.type === 'gap')).toBe(true);
    const pools = new Set(result.events.filter(isTick).map((event) => event.pool));
    for (const pool of DEMO_POOLS) {
      expect(pools.has(pool)).toBe(true);
    }
  });

  it('round-trips a freshly recorded demo session through replay', async () => {
    const record = await buildDemoRecord();
    const parsed = parseRecordText(record);
    expect(parsed.header.format).toBe('tadpole-record');
    expect(parsed.events.some((event) => event.type === 'snapshot')).toBe(true);
    expect(parsed.events.some((event) => event.type === 'accountUpdate')).toBe(true);
    expect(parsed.events.some((event) => event.type === 'disconnect')).toBe(true);
    const replayed = await replayWatch({ recordText: record });
    const again = await replayWatch({ recordText: record });
    expect(replayed.ndjson).toBe(again.ndjson);
    expect(replayed.events.some(isTick)).toBe(true);
    expect(replayed.events.some((event) => 'type' in event && event.type === 'migrated')).toBe(
      true,
    );
    const fixture = readFileSync(demoFixturePath(), 'utf8');
    expect(parseRecordText(fixture).events.length).toBeGreaterThan(10);
  });

  it('emits typed events through the demo output callback', async () => {
    const seen: PoolPipelineOutput[] = [];
    const result = await runDemo({
      output: (event) => {
        seen.push(event);
      },
    });
    expect(seen).toHaveLength(result.events.length);
    expect(JSON.stringify(serializeJson(seen[0]))).toBe(result.ndjson.split('\n')[0]);
  });

  it('rejects a missing record file with a typed decode error', () => {
    expect(() => loadRecordFile('/tmp/tadpole-missing-record.ndjson')).toThrow(RecordError);
  });
});
