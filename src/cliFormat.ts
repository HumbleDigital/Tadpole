// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { serializeJson } from './metrics.js';
import type { PoolPipelineOutput } from './poolPipeline.js';
import type { OutputFormat, PoolTick } from './types.js';

export type ResolvedOutputFormat = 'ndjson' | 'text';

export function resolveOutputFormat(
  format: OutputFormat,
  stdoutIsTty: boolean,
): ResolvedOutputFormat {
  if (format === 'ndjson' || format === 'text') {
    return format;
  }
  return stdoutIsTty ? 'text' : 'ndjson';
}

function isTick(event: PoolPipelineOutput): event is PoolTick {
  return !('type' in event);
}

function formatNullable(value: number | null): string {
  return value === null ? 'null' : String(value);
}

export function formatTickText(tick: PoolTick): string {
  const parts = [
    `pool=${tick.pool}`,
    `venue=${tick.venue}`,
    `slot=${tick.slot === null ? 'null' : String(tick.slot)}`,
    `priceQuotePerBase=${formatNullable(tick.priceQuotePerBase)}`,
    `baseReserveUi=${tick.baseReserveUi}`,
    `quoteReserveUi=${tick.quoteReserveUi}`,
    `stalenessMs=${tick.stalenessMs}`,
    `health=${tick.health}`,
    `quoteReserveChangeNet=${formatNullable(tick.quoteReserveChangeNet)}`,
    `quoteReserveChangeAbs=${formatNullable(tick.quoteReserveChangeAbs)}`,
  ];
  if (tick.priceImpactCp !== null) {
    parts.push(`priceImpactCp=${tick.priceImpactCp}`);
  }
  if (tick.reserveChange) {
    parts.push(
      `reserveChange baseDelta=${tick.reserveChange.baseDelta.toString()} quoteDelta=${tick.reserveChange.quoteDelta.toString()}`,
    );
  }
  return parts.join(' ');
}

export function formatEventText(event: Exclude<PoolPipelineOutput, PoolTick>): string {
  const parts = [
    `type=${event.type}`,
    `pool=${event.pool ?? 'null'}`,
    `venue=${event.venue ?? 'null'}`,
    `slot=${event.slot === null ? 'null' : String(event.slot)}`,
    `tsMs=${event.tsMs}`,
  ];
  if (event.type === 'stale') {
    parts.push(`stalenessMs=${event.stalenessMs}`);
  } else if (event.type === 'gap') {
    parts.push(`fromSlot=${event.fromSlot.toString()}`, `toSlot=${event.toSlot.toString()}`);
  } else if (event.type === 'closed') {
    parts.push(`reason=${event.reason}`);
  } else if (event.type === 'migrated') {
    parts.push(`fromPool=${event.fromPool}`, `toPool=${event.toPool ?? 'null'}`);
  } else if (event.type === 'candle') {
    parts.push(
      `interval=${event.interval}`,
      `open=${event.open}`,
      `high=${event.high}`,
      `low=${event.low}`,
      `close=${event.close}`,
      `startTsMs=${event.startTsMs}`,
      `endTsMs=${event.endTsMs}`,
      `updateCount=${event.updateCount}`,
    );
  } else if (event.type === 'error') {
    parts.push(`reason=${event.reason}`, `message=${event.message}`);
  } else if (event.type === 'providerSwitch') {
    parts.push(`from=${event.from}`, `to=${event.to}`, `reason=${event.reason}`);
  }
  return parts.join(' ');
}

export function formatPipelineOutput(
  event: PoolPipelineOutput,
  format: ResolvedOutputFormat,
): string {
  if (format === 'ndjson') {
    return `${JSON.stringify(serializeJson(event))}\n`;
  }
  const line = isTick(event) ? formatTickText(event) : formatEventText(event);
  return `${line}\n`;
}

export function formatJsonLine(value: unknown): string {
  return `${JSON.stringify(serializeJson(value))}\n`;
}

export function formatLabeledLines(fields: ReadonlyArray<readonly [string, string]>): string {
  return `${fields.map(([label, value]) => `${label}: ${value}`).join('\n')}\n`;
}
