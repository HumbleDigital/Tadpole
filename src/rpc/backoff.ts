// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

export type BackoffInput = {
  readonly attempt: number;
  readonly initialDelayMs: number;
  readonly maxDelayMs: number;
  readonly jitterRatio: number;
  readonly random: number;
};

export function computeBackoffMs(input: BackoffInput): number {
  const exp = Math.min(input.maxDelayMs, input.initialDelayMs * 2 ** input.attempt);
  const jitterSpan = exp * input.jitterRatio;
  const jittered = exp - jitterSpan + input.random * (2 * jitterSpan);
  return Math.max(0, Math.round(jittered));
}

export function parseRetryAfterMs(header: string | null, nowMs: number): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (/^[0-9]+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isNaN(dateMs)) return undefined;
  return Math.max(0, dateMs - nowMs);
}
