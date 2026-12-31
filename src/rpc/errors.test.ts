// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { SolanaError, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR } from '@solana/kit';
import { describe, expect, it } from 'vitest';
import { classifyReadError, isAbortError, RpcReadError } from './errors.js';
import { systemClock } from './clock.js';

describe('classifyReadError', () => {
  it('marks 5xx as retryable and 400 as terminal', () => {
    const retry = classifyReadError(
      new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, {
        statusCode: 503,
        headers: new Headers(),
        message: 'unavailable',
      }),
      0,
    );
    const terminal = classifyReadError(
      new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, {
        statusCode: 400,
        headers: new Headers(),
        message: 'bad',
      }),
      0,
    );
    expect(retry.retryable).toBe(true);
    expect(terminal.retryable).toBe(false);
  });

  it('redacts credentials in error messages', () => {
    const error = classifyReadError(
      new Error('failed https://rpc.example/?api_key=leak-me-please'),
      0,
    );
    expect(error.message).not.toContain('leak-me-please');
  });

  it('detects abort errors', () => {
    const abort = new Error('stop');
    abort.name = 'AbortError';
    expect(isAbortError(abort)).toBe(true);
    expect(classifyReadError(abort, 0).retryable).toBe(false);
    expect(classifyReadError(new RpcReadError('x', { retryable: true }), 0).retryable).toBe(true);
  });
});

describe('systemClock', () => {
  it('sleeps and reports time', async () => {
    const start = systemClock.now();
    await systemClock.sleep(1);
    expect(systemClock.now()).toBeGreaterThanOrEqual(start);
    expect(systemClock.random()).toBeGreaterThanOrEqual(0);
  });

  it('rejects when the abort signal is already aborted', async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(systemClock.sleep(10, abort.signal)).rejects.toBeInstanceOf(Error);
  });

  it('rejects when aborted during sleep', async () => {
    const abort = new AbortController();
    const pending = systemClock.sleep(50, abort.signal);
    abort.abort();
    await expect(pending).rejects.toBeInstanceOf(Error);
  });
});
