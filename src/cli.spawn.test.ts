// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { invokedAsCli } from './cli.js';
import { demoFixturePath, DEMO_BASE_MINT } from './demoFixture.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = join(repoRoot, 'dist', 'cli.js');

type CliCloseResult = {
  readonly code: number | null;
  readonly stderr: string;
  readonly stdout: string;
};

function requireCli(): void {
  if (!existsSync(cliPath)) {
    throw new Error(`Built CLI is missing at ${cliPath}`);
  }
}

function spawnCli(
  args: readonly string[],
  options: {
    readonly entry?: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly onStdoutLine?: (child: ReturnType<typeof spawn>) => void;
  } = {},
): Promise<CliCloseResult> {
  requireCli();
  return new Promise((resolve, reject) => {
    const child = spawn(
      options.entry ?? process.execPath,
      options.entry ? [...args] : [cliPath, ...args],
      {
        cwd: repoRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: options.env ?? process.env,
      },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      options.onStdoutLine?.(child);
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`CLI did not exit: ${args.join(' ')}`));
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

function hangRpcServer(): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const sockets = new Set<{ destroy: () => void }>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => undefined);
      socket.on('close', () => {
        sockets.delete(socket);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('hang RPC server did not bind a TCP port'));
        return;
      }
      resolve({
        port: address.port,
        close: () =>
          new Promise((closeResolve, closeReject) => {
            for (const socket of sockets) socket.destroy();
            server.close((error) => {
              if (error) closeReject(error);
              else closeResolve();
            });
          }),
      });
    });
  });
}

describe('CLI process entry', () => {
  it('prints help when the bin is launched through a symlink', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tadpole-bin-'));
    const link = join(dir, 'tadpole');
    symlinkSync(cliPath, link);
    const result = await spawnCli(['--help'], { entry: link });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Usage: tadpole <command> [options]');
    expect(result.stderr).toBe('');
  });

  it('treats a realpath of a symlinked entry as the CLI module', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tadpole-entry-'));
    const link = join(dir, 'cli.js');
    symlinkSync(cliPath, link);
    expect(invokedAsCli(link, new URL(`file://${cliPath}`).href)).toBe(true);
  });

  it('prints watch usage for watch --help', async () => {
    const result = await spawnCli(['watch', '--help']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Usage: tadpole watch <pool...>');
    expect(result.stdout).toContain('--replay <file>');
    expect(result.stdout).not.toContain('Commands:');
    expect(result.stderr).toBe('');
  });

  it('exits 0 with no unsettled await warning when watch --replay finishes', async () => {
    const result = await spawnCli([
      'watch',
      '--replay',
      demoFixturePath(),
      '--base-mint',
      DEMO_BASE_MINT,
      '--json',
    ]);
    expect(result.code).toBe(0);
    expect(result.stderr).not.toMatch(/unsettled top-level await/i);
    expect(result.stdout.length).toBeGreaterThan(0);
  });

  it(
    'exits 0 with no unsettled await warning on SIGINT during watch',
    { timeout: 15_000 },
    async () => {
      const server = await hangRpcServer();
      try {
        requireCli();
        const child = spawn(process.execPath, [cliPath, 'watch', DEMO_BASE_MINT, '--json'], {
          cwd: repoRoot,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...process.env,
            TADPOLE_RPC_URL: `http://127.0.0.1:${server.port}`,
            TADPOLE_RECONNECT_MAX_ATTEMPTS: '32',
          },
        });
        let stderr = '';
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk: string) => {
          stderr += chunk;
        });
        const started = Date.now();
        while (!stderr.includes('Watching') && Date.now() - started < 5_000) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(stderr).toContain('Watching');
        child.kill('SIGINT');
        const code = await new Promise<number | null>((resolve, reject) => {
          const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error('CLI did not exit after SIGINT'));
          }, 10_000);
          child.on('close', (exitCode) => {
            clearTimeout(timer);
            resolve(exitCode);
          });
        });
        expect(code).toBe(0);
        expect(stderr).not.toMatch(/unsettled top-level await/i);
      } finally {
        await server.close();
      }
    },
  );
});
