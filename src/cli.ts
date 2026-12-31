#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Address } from '@solana/kit';
import { loadTadpoleConfig, type TadpoleConfig } from './config.js';
import { CliUsageError, EXIT_OK, EXIT_USAGE, errorMessage, exitCodeFor } from './cliErrors.js';
import {
  formatJsonLine,
  formatLabeledLines,
  formatPipelineOutput,
  resolveOutputFormat,
  type ResolvedOutputFormat,
} from './cliFormat.js';
import { createCliLogger, type CliLogger } from './cliLog.js';
import { attachCliStdout, mergeAbortSignals, type CliStdoutHandle } from './cliOutput.js';
import { cliUsage, parseCli, type CliCommand } from './cliParse.js';
import { installShutdownSignals } from './shutdown.js';
import { runLiveWatch, runSnapshot } from './cliRuntime.js';
import {
  decodePoolAccount,
  loadAccountBytes,
  requireAddress,
  type DecodeJson,
  type InspectJson,
} from './decodePool.js';
import { replayWatch, runDemo } from './demo.js';
import {
  createDiscoverClient,
  discoverPools,
  requireDiscoverKey,
  type DiscoverClient,
} from './discover.js';
import { RecordError } from './record.js';
import { createReadOnlyRpc, type ReadOnlyRpc, type ReadOnlyRpcDeps } from './rpc/client.js';
import { createVenueRegistry } from './venues/registry.js';
import { VenueError } from './venues/errors.js';

export type CliWriter = {
  write(chunk: string): void;
  isTTY?: boolean;
};

export type CliDeps = {
  readonly argv: readonly string[];
  readonly env?: NodeJS.Dict<string>;
  readonly cwd?: string;
  readonly stdout?: CliWriter;
  readonly stderr?: CliWriter;
  readonly rpcDeps?: ReadOnlyRpcDeps;
  readonly discoverClient?: DiscoverClient;
  readonly abortSignal?: AbortSignal;
};

function orientationOf(config: TadpoleConfig) {
  return {
    ...(config.baseMint ? { baseMint: config.baseMint } : {}),
    ...(config.quoteMint ? { quoteMint: config.quoteMint } : {}),
  };
}

function writeDecode(json: DecodeJson, format: ResolvedOutputFormat, stdout: CliWriter): void {
  if (format === 'ndjson') {
    stdout.write(formatJsonLine(json));
    return;
  }
  stdout.write(
    formatLabeledLines([
      ['venue', json.venue],
      ['pool', json.pool],
      ['owner', json.owner],
      ['slot', json.slot === null ? 'null' : String(json.slot)],
      ['baseMint', json.baseMint],
      ['quoteMint', json.quoteMint],
      ['baseReserve', json.baseReserve],
      ['quoteReserve', json.quoteReserve],
      ['baseDecimals', String(json.baseDecimals)],
      ['quoteDecimals', String(json.quoteDecimals)],
      [
        'priceQuotePerBase',
        json.priceQuotePerBase === null ? 'null' : String(json.priceQuotePerBase),
      ],
    ]),
  );
}

function writeInspect(json: InspectJson, format: ResolvedOutputFormat, stdout: CliWriter): void {
  if (format === 'ndjson') {
    stdout.write(formatJsonLine(json));
    return;
  }
  const fields: Array<readonly [string, string]> = [
    ['account', json.account ?? 'null'],
    ['owner', json.owner],
    ['slot', json.slot === null ? 'null' : String(json.slot)],
    ['lamports', json.lamports],
    ['executable', String(json.executable)],
    ['dataLength', String(json.dataLength)],
  ];
  if (json.decode) {
    fields.push(
      ['venue', json.decode.venue],
      ['pool', json.decode.pool],
      ['baseMint', json.decode.baseMint],
      ['quoteMint', json.decode.quoteMint],
      [
        'priceQuotePerBase',
        json.decode.priceQuotePerBase === null ? 'null' : String(json.decode.priceQuotePerBase),
      ],
    );
  } else {
    fields.push(['decode', 'null']);
  }
  stdout.write(formatLabeledLines(fields));
}

async function withRpc<T>(
  config: TadpoleConfig,
  deps: CliDeps,
  fn: (rpc: ReadOnlyRpc) => Promise<T>,
): Promise<T> {
  const rpc = createReadOnlyRpc(config, deps.rpcDeps);
  try {
    return await fn(rpc);
  } finally {
    rpc.close();
  }
}

async function runDecodeOrInspect(
  command: CliCommand,
  config: TadpoleConfig,
  format: ResolvedOutputFormat,
  deps: CliDeps,
  stdout: CliWriter,
): Promise<void> {
  const positional = command.positionals[0];
  const labeled =
    command.name === 'inspect'
      ? (command.account ?? positional)
      : (positional ?? command.poolLabel);
  let accountAddress: Address | undefined;
  if (labeled) {
    try {
      accountAddress = requireAddress(labeled, 'account');
    } catch {
      throw new CliUsageError(`Invalid account: ${labeled}`);
    }
  }
  const needsRpc = !command.data;
  const execute = async (rpc: ReadOnlyRpc | undefined): Promise<void> => {
    const loaded = await loadAccountBytes({
      rpc,
      address: accountAddress,
      data: command.data,
      owner: command.owner,
    });
    if (command.name === 'decode') {
      const pool =
        accountAddress ??
        (command.poolLabel ? requireAddress(command.poolLabel, 'pool') : undefined);
      if (!pool) {
        throw new CliUsageError('decode requires a pool address or --pool with --data and --owner');
      }
      if (!rpc) {
        throw new VenueError('decodeFailed', 'RPC client is required to resolve mint decimals');
      }
      const decoded = await decodePoolAccount({
        rpc,
        registry: createVenueRegistry(),
        pool,
        owner: loaded.owner,
        data: loaded.data,
        slot: loaded.slot,
        orientation: orientationOf(config),
      });
      writeDecode(decoded.json, format, stdout);
      return;
    }
    let decode: DecodeJson | null = null;
    const registry = createVenueRegistry();
    if (registry.get(loaded.owner)) {
      const pool = accountAddress ?? command.poolLabel;
      if (!pool) {
        throw new CliUsageError('inspect of a supported venue requires --account or --pool');
      }
      if (!rpc) {
        throw new VenueError('decodeFailed', 'RPC client is required to resolve mint decimals');
      }
      const decoded = await decodePoolAccount({
        rpc,
        registry,
        pool: requireAddress(pool, 'pool'),
        owner: loaded.owner,
        data: loaded.data,
        slot: loaded.slot,
        orientation: orientationOf(config),
      });
      decode = decoded.json;
    }
    writeInspect(
      {
        version: 1,
        account: accountAddress ?? null,
        owner: loaded.owner,
        slot: loaded.slot,
        lamports: loaded.lamports.toString(),
        executable: loaded.executable,
        dataLength: loaded.data.length,
        decode,
      },
      format,
      stdout,
    );
  };

  if (needsRpc || command.name === 'decode' || Boolean(command.data)) {
    await withRpc(config, deps, (rpc) => execute(rpc));
    return;
  }
  await execute(undefined);
}

function poolsFrom(command: CliCommand, config: TadpoleConfig): Address[] {
  const raw = command.positionals.length > 0 ? command.positionals : [...config.pools];
  if (raw.length === 0) {
    throw new CliUsageError(`${command.name} requires at least one pool address`);
  }
  return raw.map((value, index) => {
    try {
      return requireAddress(value, `pool[${index}]`);
    } catch {
      throw new CliUsageError(`Invalid pool[${index}]: ${value}`);
    }
  });
}

export async function runCli(deps: CliDeps): Promise<number> {
  const stdoutHandle: CliStdoutHandle | undefined = deps.stdout
    ? undefined
    : attachCliStdout(process.stdout);
  const stdout = deps.stdout ?? stdoutHandle!.writer;
  const stderr = deps.stderr ?? process.stderr;
  const shutdown = stdoutHandle ? new AbortController() : undefined;
  const uninstallSignals = shutdown
    ? installShutdownSignals(() => {
        shutdown.abort();
      })
    : undefined;
  const abortSignal = mergeAbortSignals(
    mergeAbortSignals(deps.abortSignal, stdoutHandle?.abortSignal),
    shutdown?.signal,
  );
  const parsed = parseCli(deps.argv);
  try {
    if (!parsed.ok) {
      stderr.write(`${parsed.message}\n`);
      return EXIT_USAGE;
    }
    if (parsed.kind === 'help') {
      stdout.write(`${cliUsage(parsed.command)}\n`);
      return EXIT_OK;
    }

    let logger: CliLogger | undefined;
    try {
      const config = loadTadpoleConfig({
        argv: deps.argv,
        env: deps.env ?? {},
        cwd: deps.cwd ?? process.cwd(),
      });
      logger = createCliLogger(config.logLevel, (chunk) => stderr.write(chunk));
      const format = resolveOutputFormat(config.outputFormat, Boolean(stdout.isTTY));
      const emit = (event: Parameters<typeof formatPipelineOutput>[0]): void => {
        if (abortSignal?.aborted) return;
        stdout.write(formatPipelineOutput(event, format));
      };

      if (parsed.name === 'demo') {
        logger.info('Running Tadpole demo');
        await runDemo({
          output: emit,
          ...(abortSignal ? { abortSignal } : {}),
        });
        return EXIT_OK;
      }

      if (parsed.name === 'discover') {
        const mint = parsed.positionals[0];
        if (!mint) {
          throw new CliUsageError('discover requires a mint address');
        }
        const client =
          deps.discoverClient ?? (await createDiscoverClient(requireDiscoverKey(deps.env ?? {})));
        const result = await discoverPools(mint, client);
        if (format === 'ndjson') {
          stdout.write(formatJsonLine(result));
        } else {
          stdout.write(`mint: ${result.mint}\n`);
          for (const pool of result.pools) {
            stdout.write(`pool=${pool.pool} market=${pool.market} quoteMint=${pool.quoteMint}\n`);
          }
        }
        return EXIT_OK;
      }

      if (parsed.name === 'decode' || parsed.name === 'inspect') {
        await runDecodeOrInspect(parsed, config, format, deps, stdout);
        return EXIT_OK;
      }

      if (parsed.name === 'snapshot') {
        const pool = poolsFrom(parsed, config)[0];
        if (!pool) {
          throw new CliUsageError('snapshot requires a pool address');
        }
        await runSnapshot(config, pool, {
          emit,
          ...(deps.rpcDeps ? { rpcDeps: deps.rpcDeps } : {}),
        });
        return EXIT_OK;
      }

      if (parsed.replay) {
        const pools = parsed.positionals.length > 0 ? poolsFrom(parsed, config) : undefined;
        try {
          await replayWatch({
            recordPath: parsed.replay,
            config,
            output: emit,
            ...(pools ? { pools } : {}),
            ...(abortSignal ? { abortSignal } : {}),
          });
        } catch (error) {
          if (abortSignal?.aborted || stdoutHandle?.closed()) return EXIT_OK;
          if (error instanceof RecordError) throw error;
          throw new RecordError(error instanceof Error ? error.message : 'Replay failed');
        }
        return EXIT_OK;
      }

      const pools = poolsFrom(parsed, config);
      logger.info(`Watching ${pools.length} pool(s)`);
      await runLiveWatch(config, pools, {
        emit,
        ...(parsed.record ? { recordPath: parsed.record } : {}),
        ...(deps.rpcDeps ? { rpcDeps: deps.rpcDeps } : {}),
        ...(abortSignal ? { abortSignal } : {}),
      });
      return EXIT_OK;
    } catch (error) {
      if (abortSignal?.aborted || stdoutHandle?.closed()) return EXIT_OK;
      const message = errorMessage(error);
      if (logger) logger.error(message);
      else stderr.write(`${message}\n`);
      return exitCodeFor(error);
    }
  } finally {
    uninstallSignals?.();
    stdoutHandle?.dispose();
  }
}

function canonicalCliPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

export function invokedAsCli(entry = process.argv[1], moduleUrl = import.meta.url): boolean {
  if (!entry) return false;
  try {
    return canonicalCliPath(fileURLToPath(moduleUrl)) === canonicalCliPath(entry);
  } catch {
    return false;
  }
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const code = await runCli({
    argv,
    env: process.env,
    cwd: process.cwd(),
  });
  process.exitCode = code;
  return code;
}

if (invokedAsCli()) {
  await main();
}
