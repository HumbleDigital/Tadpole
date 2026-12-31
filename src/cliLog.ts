// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { redactText } from './redact.js';
import type { LogLevel } from './types.js';

const LEVEL_ORDER: Record<LogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

export type CliLogger = {
  error(message: string): void;
  warn(message: string): void;
  info(message: string): void;
  debug(message: string): void;
};

export function createCliLogger(level: LogLevel, write: (chunk: string) => void): CliLogger {
  const threshold = LEVEL_ORDER[level];
  const emit = (entryLevel: LogLevel, message: string): void => {
    if (LEVEL_ORDER[entryLevel] > threshold) return;
    write(`${entryLevel} ${redactText(message)}\n`);
  };
  return {
    error: (message) => emit('error', message),
    warn: (message) => emit('warn', message),
    info: (message) => emit('info', message),
    debug: (message) => emit('debug', message),
  };
}
