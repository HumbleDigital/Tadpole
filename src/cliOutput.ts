// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

export type CliOutputWriter = {
  write(chunk: string): void;
  isTTY?: boolean;
};

export type CliStdoutStream = {
  write(chunk: string, callback?: (error?: Error | null) => void): boolean;
  isTTY?: boolean;
  destroyed?: boolean;
  writableEnded?: boolean;
  on(event: 'error', listener: (error: unknown) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  off?(event: 'error', listener: (error: unknown) => void): unknown;
  off?(event: 'close', listener: () => void): unknown;
};

export type CliStdoutHandle = {
  readonly writer: CliOutputWriter;
  readonly abortSignal: AbortSignal;
  closed(): boolean;
  dispose(): void;
};

const STDOUT_CLOSED_CODES = new Set([
  'EPIPE',
  'ECONNRESET',
  'ERR_STREAM_DESTROYED',
  'ERR_STREAM_WRITE_AFTER_END',
]);

export function isStdoutClosedError(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) {
    return false;
  }
  return STDOUT_CLOSED_CODES.has(String(error.code));
}

export function attachCliStdout(stream: CliStdoutStream | NodeJS.WriteStream): CliStdoutHandle {
  const output = stream as CliStdoutStream;
  const controller = new AbortController();
  let closed = false;

  const markClosed = (): void => {
    if (closed) return;
    closed = true;
    controller.abort();
  };

  const onError = (error: unknown): void => {
    if (isStdoutClosedError(error)) {
      markClosed();
      return;
    }
    throw error;
  };

  const onClose = (): void => {
    markClosed();
  };

  output.on('error', onError);
  output.on('close', onClose);

  const writer: CliOutputWriter = {
    get isTTY() {
      return Boolean(output.isTTY);
    },
    write(chunk: string): void {
      if (closed || output.destroyed || output.writableEnded) {
        markClosed();
        return;
      }
      try {
        output.write(chunk, (error) => {
          if (!error) return;
          if (isStdoutClosedError(error)) {
            markClosed();
            return;
          }
          throw error;
        });
      } catch (error) {
        if (isStdoutClosedError(error)) {
          markClosed();
          return;
        }
        throw error;
      }
    },
  };

  return {
    writer,
    abortSignal: controller.signal,
    closed: () => closed,
    dispose(): void {
      output.off?.('error', onError);
      output.off?.('close', onClose);
    },
  };
}

export function mergeAbortSignals(
  left: AbortSignal | undefined,
  right: AbortSignal | undefined,
): AbortSignal | undefined {
  if (left && right) return AbortSignal.any([left, right]);
  return left ?? right;
}
