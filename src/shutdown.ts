// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

export type SignalSource = {
  on(event: 'SIGINT' | 'SIGTERM', listener: () => void): void;
  off(event: 'SIGINT' | 'SIGTERM', listener: () => void): void;
};

export function installShutdownSignals(
  dispose: () => void | Promise<void>,
  source: SignalSource = process,
): () => void {
  let shuttingDown = false;
  const handle = (): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    void dispose();
  };
  source.on('SIGINT', handle);
  source.on('SIGTERM', handle);
  return () => {
    source.off('SIGINT', handle);
    source.off('SIGTERM', handle);
  };
}
