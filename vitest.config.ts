// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/venues/testkit.ts', 'src/streamTestkit.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: {
        lines: 80,
        branches: 70,
        functions: 80,
        statements: 80,
      },
    },
  },
});
