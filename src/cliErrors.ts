// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { ConfigError } from './config.js';
import { RecordError } from './record.js';
import { redactText } from './redact.js';
import { RpcReadError } from './rpc/errors.js';
import { VenueError } from './venues/errors.js';

export const EXIT_OK = 0;
export const EXIT_USAGE = 2;
export const EXIT_RPC = 3;
export const EXIT_DECODE = 4;

export class CliUsageError extends Error {
  override readonly name = 'CliUsageError';
}

export function exitCodeFor(error: unknown): number {
  if (error instanceof CliUsageError || error instanceof ConfigError) {
    return EXIT_USAGE;
  }
  if (error instanceof RecordError || error instanceof VenueError) {
    return EXIT_DECODE;
  }
  if (error instanceof RpcReadError) {
    return EXIT_RPC;
  }
  if (error instanceof Error && error.name === 'DiscoverError') {
    return EXIT_RPC;
  }
  return EXIT_RPC;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return redactText(error.message);
  }
  return 'Tadpole failed';
}
