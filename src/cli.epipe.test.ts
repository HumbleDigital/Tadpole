// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { demoFixturePath, DEMO_BASE_MINT } from './demoFixture.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = join(repoRoot, 'dist', 'cli.js');

type CliCloseResult = {
  readonly code: number | null;
  readonly stderr: string;
  readonly stdout: string;
};

function spawnCliUntilStdoutCloses(args: readonly string[]): Promise<CliCloseResult> {
  return new Promise((resolve, reject) => {
    if (!existsSync(cliPath)) {
      reject(new Error(`Built CLI is missing at ${cliPath}`));
      return;
    }
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    let stdout = '';
    let stderr = '';
    let closedReader = false;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      if (!closedReader && stdout.includes('\n')) {
        closedReader = true;
        child.stdout.destroy();
      }
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`CLI did not exit after stdout closed: ${args.join(' ')}`));
    }, 10_000);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stderr, stdout });
    });
  });
}

function expectCleanBrokenPipeExit(result: CliCloseResult): void {
  expect(result.code).toBe(0);
  expect(result.stderr).not.toMatch(/EPIPE|Unhandled 'error' event|^\s*at /m);
  expect(result.stderr).not.toMatch(/Error: write/);
}

describe('CLI stdout EPIPE', () => {
  it('exits 0 when demo stdout closes after the first line', async () => {
    const result = await spawnCliUntilStdoutCloses(['demo', '--json']);
    expectCleanBrokenPipeExit(result);
  });

  it('exits 0 when watch --replay stdout closes after the first line', async () => {
    const result = await spawnCliUntilStdoutCloses([
      'watch',
      '--replay',
      demoFixturePath(),
      '--base-mint',
      DEMO_BASE_MINT,
      '--json',
    ]);
    expectCleanBrokenPipeExit(result);
  });
});
