// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { attachCliStdout, isStdoutClosedError, mergeAbortSignals } from './cliOutput.js';

class FakeStdout extends EventEmitter {
  isTTY = false;
  destroyed = false;
  writableEnded = false;
  chunks: string[] = [];
  failWith: Error | undefined;
  throwOnWrite: Error | undefined;

  write(chunk: string, callback?: (error?: Error | null) => void): boolean {
    if (this.throwOnWrite) throw this.throwOnWrite;
    this.chunks.push(chunk);
    callback?.(this.failWith ?? null);
    return true;
  }
}

function pipeError(code: string): Error {
  const error = new Error(`write ${code}`);
  (error as Error & { code: string }).code = code;
  return error;
}

describe('cli stdout output layer', () => {
  it('detects broken-pipe write errors', () => {
    expect(isStdoutClosedError(pipeError('EPIPE'))).toBe(true);
    expect(isStdoutClosedError(pipeError('ECONNRESET'))).toBe(true);
    expect(isStdoutClosedError(new Error('nope'))).toBe(false);
    expect(isStdoutClosedError(null)).toBe(false);
  });

  it('stops writing and aborting when stdout emits EPIPE', () => {
    const stream = new FakeStdout();
    const handle = attachCliStdout(stream);
    handle.writer.write('first\n');
    expect(stream.chunks).toEqual(['first\n']);
    stream.emit('error', pipeError('EPIPE'));
    expect(handle.closed()).toBe(true);
    expect(handle.abortSignal.aborted).toBe(true);
    handle.writer.write('second\n');
    expect(stream.chunks).toEqual(['first\n']);
    handle.dispose();
  });

  it('treats a write callback EPIPE as a closed reader', () => {
    const stream = new FakeStdout();
    stream.failWith = pipeError('EPIPE');
    const handle = attachCliStdout(stream);
    handle.writer.write('line\n');
    expect(handle.closed()).toBe(true);
    expect(handle.abortSignal.aborted).toBe(true);
    handle.dispose();
  });

  it('treats a destroyed stream as a closed reader', () => {
    const stream = new FakeStdout();
    const handle = attachCliStdout(stream);
    stream.destroyed = true;
    handle.writer.write('line\n');
    expect(handle.closed()).toBe(true);
    expect(stream.chunks).toEqual([]);
    handle.dispose();
  });

  it('rethrows stdout errors that are not a closed reader', () => {
    const stream = new FakeStdout();
    const handle = attachCliStdout(stream);
    expect(() => stream.emit('error', new Error('disk full'))).toThrow(/disk full/);
    handle.dispose();
  });

  it('merges abort signals', () => {
    const left = new AbortController();
    const right = new AbortController();
    expect(mergeAbortSignals(undefined, undefined)).toBeUndefined();
    expect(mergeAbortSignals(left.signal, undefined)).toBe(left.signal);
    const merged = mergeAbortSignals(left.signal, right.signal);
    expect(merged?.aborted).toBe(false);
    right.abort();
    expect(merged?.aborted).toBe(true);
  });
});
