// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { isSolanaError, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR } from '@solana/kit';
import { redactText } from '../redact.js';

export class RpcReadError extends Error {
  override readonly name = 'RpcReadError';
  readonly retryable: boolean;
  readonly statusCode: number | undefined;
  readonly retryAfterMs: number | undefined;

  constructor(
    message: string,
    options: {
      retryable: boolean;
      statusCode?: number;
      retryAfterMs?: number;
      cause?: unknown;
    },
  ) {
    super(redactText(message), options.cause === undefined ? undefined : { cause: options.cause });
    this.retryable = options.retryable;
    this.statusCode = options.statusCode;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export function classifyReadError(error: unknown, nowMs: number): RpcReadError {
  if (error instanceof RpcReadError) {
    return error;
  }
  if (isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR)) {
    const statusCode = error.context.statusCode;
    const retryAfterHeader = error.context.headers.get('retry-after');
    const retryAfterMs = parseRetryAfterHeader(retryAfterHeader, nowMs);
    if (statusCode === 429) {
      return new RpcReadError(`RPC rate limited (${statusCode})`, {
        retryable: true,
        statusCode,
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
        cause: error,
      });
    }
    const retryable = statusCode >= 500 || statusCode === 408;
    return new RpcReadError(`RPC HTTP error (${statusCode})`, {
      retryable,
      statusCode,
      cause: error,
    });
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return new RpcReadError('RPC request aborted', { retryable: false, cause: error });
  }
  const message = error instanceof Error ? error.message : 'RPC read failed';
  return new RpcReadError(message, { retryable: true, cause: error });
}

function parseRetryAfterHeader(header: string | null, nowMs: number): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (/^[0-9]+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isNaN(dateMs)) return undefined;
  return Math.max(0, dateMs - nowMs);
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === 'AbortError') ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as { name: unknown }).name === 'AbortError')
  );
}
