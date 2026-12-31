// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { address, isAddress, type Address } from '@solana/kit';
import { redactUrl } from './redact.js';
import type { Commitment, LogLevel, OutputFormat } from './types.js';

export const DEFAULT_RPC_URL = 'https://api.mainnet-beta.solana.com';
export const DEFAULT_CONFIG_FILENAMES = ['tadpole.config.json'] as const;
export const DEFAULT_SETTLE_MS = 400;
export const MAX_SETTLE_MS = 5_000;

export type ReconnectConfig = {
  readonly maxAttempts: number;
  readonly initialDelayMs: number;
  readonly maxDelayMs: number;
  readonly jitterRatio: number;
  readonly failoverAfter: number;
};

export type RpcEndpoints = {
  readonly primaryUrl: string;
  readonly fallbackUrl: string | undefined;
};

export type TadpoleConfig = {
  readonly pools: readonly Address[];
  readonly baseMint: Address | undefined;
  readonly quoteMint: Address | undefined;
  readonly commitment: Commitment;
  readonly candleIntervals: readonly string[];
  readonly subscriptionLimit: number;
  readonly settleMs: number;
  readonly reconnect: ReconnectConfig;
  readonly logLevel: LogLevel;
  readonly outputFormat: OutputFormat;
  readonly rpc: RpcEndpoints;
  readonly configPath: string | undefined;
};

export type ConfigInput = {
  readonly argv?: readonly string[];
  readonly env?: NodeJS.Dict<string>;
  readonly cwd?: string;
  readonly readFile?: (path: string) => string;
};

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

const COMMITMENTS = new Set<Commitment>(['processed', 'confirmed', 'finalized']);
const LOG_LEVELS = new Set<LogLevel>(['error', 'warn', 'info', 'debug']);
const OUTPUT_FORMATS = new Set<OutputFormat>(['auto', 'ndjson', 'text']);
const CANDLE_INTERVAL = /^(?:[1-9][0-9]*)(?:s|m|h|d)$/;

const DEFAULTS = {
  commitment: 'confirmed' as const,
  candleIntervals: ['1m'] as const,
  subscriptionLimit: 32,
  settleMs: DEFAULT_SETTLE_MS,
  reconnect: {
    maxAttempts: 5,
    initialDelayMs: 250,
    maxDelayMs: 8000,
    jitterRatio: 0.2,
    failoverAfter: 3,
  },
  logLevel: 'info' as const,
  outputFormat: 'auto' as const,
};

type PartialLayer = {
  pools?: string[];
  baseMint?: string;
  quoteMint?: string;
  commitment?: string;
  candleIntervals?: string[];
  subscriptionLimit?: string | number;
  settleMs?: string | number;
  reconnectMaxAttempts?: string | number;
  reconnectInitialDelayMs?: string | number;
  reconnectMaxDelayMs?: string | number;
  reconnectJitterRatio?: string | number;
  reconnectFailoverAfter?: string | number;
  logLevel?: string;
  outputFormat?: string;
  configPath?: string;
};

function fail(message: string): never {
  throw new ConfigError(message);
}

function parseAddress(value: string, label: string): Address {
  if (!isAddress(value)) {
    fail(`Invalid ${label}: ${value}`);
  }
  return address(value);
}

function parseHttpUrl(value: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    fail(`Invalid ${label}: ${redactUrl(value)}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    fail(`Invalid ${label}: URL must use http or https (${redactUrl(value)})`);
  }
  return value;
}

function parsePositiveInt(value: string | number, label: string, max?: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    fail(`Invalid ${label}: must be a positive integer`);
  }
  if (max !== undefined && parsed > max) {
    fail(`Invalid ${label}: must be <= ${max}`);
  }
  return parsed;
}

function parseNonNegativeInt(value: string | number, label: string, max?: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    fail(`Invalid ${label}: must be a non-negative integer`);
  }
  if (max !== undefined && parsed > max) {
    fail(`Invalid ${label}: must be <= ${max}`);
  }
  return parsed;
}

function parseNonNegativeNumber(value: string | number, label: string, max?: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    fail(`Invalid ${label}: must be a number >= 0`);
  }
  if (max !== undefined && parsed > max) {
    fail(`Invalid ${label}: must be <= ${max}`);
  }
  return parsed;
}

function rejectEmptyEntries(parts: readonly string[], label: string): string[] {
  const trimmed = parts.map((part) => part.trim());
  if (trimmed.some((part) => part.length === 0)) {
    fail(`Invalid ${label}: empty entries are not allowed`);
  }
  return trimmed;
}

function splitList(value: string, label: string): string[] {
  return rejectEmptyEntries(value.split(','), label);
}

function asStringArray(value: unknown, label: string): string[] {
  if (typeof value === 'string') {
    return splitList(value, label);
  }
  if (Array.isArray(value) && value.every((entry) => typeof entry === 'string')) {
    return rejectEmptyEntries(value, label);
  }
  fail(`Invalid ${label}: expected a string or string array`);
}

function readJsonObject(raw: string, path: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    fail(`Invalid config file ${path}: JSON parse failed`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail(`Invalid config file ${path}: expected a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

function layerFromFile(record: Record<string, unknown>): PartialLayer {
  const layer: PartialLayer = {};
  if ('rpcUrl' in record || 'rpc' in record || 'fallbackRpcUrl' in record) {
    fail('RPC URLs and API keys must come from environment variables, not the config file');
  }
  if (record.pools !== undefined) layer.pools = asStringArray(record.pools, 'pools');
  if (typeof record.baseMint === 'string') layer.baseMint = record.baseMint;
  if (typeof record.quoteMint === 'string') layer.quoteMint = record.quoteMint;
  if (typeof record.commitment === 'string') layer.commitment = record.commitment;
  if (record.candleIntervals !== undefined) {
    layer.candleIntervals = asStringArray(record.candleIntervals, 'candleIntervals');
  }
  if (
    typeof record.subscriptionLimit === 'number' ||
    typeof record.subscriptionLimit === 'string'
  ) {
    layer.subscriptionLimit = record.subscriptionLimit;
  }
  if (typeof record.settleMs === 'number' || typeof record.settleMs === 'string') {
    layer.settleMs = record.settleMs;
  }
  if (
    record.reconnect &&
    typeof record.reconnect === 'object' &&
    !Array.isArray(record.reconnect)
  ) {
    const reconnect = record.reconnect as Record<string, unknown>;
    if (typeof reconnect.maxAttempts === 'number' || typeof reconnect.maxAttempts === 'string') {
      layer.reconnectMaxAttempts = reconnect.maxAttempts;
    }
    if (
      typeof reconnect.initialDelayMs === 'number' ||
      typeof reconnect.initialDelayMs === 'string'
    ) {
      layer.reconnectInitialDelayMs = reconnect.initialDelayMs;
    }
    if (typeof reconnect.maxDelayMs === 'number' || typeof reconnect.maxDelayMs === 'string') {
      layer.reconnectMaxDelayMs = reconnect.maxDelayMs;
    }
    if (typeof reconnect.jitterRatio === 'number' || typeof reconnect.jitterRatio === 'string') {
      layer.reconnectJitterRatio = reconnect.jitterRatio;
    }
    if (
      typeof reconnect.failoverAfter === 'number' ||
      typeof reconnect.failoverAfter === 'string'
    ) {
      layer.reconnectFailoverAfter = reconnect.failoverAfter;
    }
  }
  if (typeof record.logLevel === 'string') layer.logLevel = record.logLevel;
  if (typeof record.outputFormat === 'string') layer.outputFormat = record.outputFormat;
  return layer;
}

function layerFromEnv(env: NodeJS.Dict<string>): PartialLayer {
  const layer: PartialLayer = {};
  if (env.TADPOLE_POOLS) layer.pools = splitList(env.TADPOLE_POOLS, 'TADPOLE_POOLS');
  if (env.TADPOLE_BASE_MINT) layer.baseMint = env.TADPOLE_BASE_MINT;
  if (env.TADPOLE_QUOTE_MINT) layer.quoteMint = env.TADPOLE_QUOTE_MINT;
  if (env.TADPOLE_COMMITMENT) layer.commitment = env.TADPOLE_COMMITMENT;
  if (env.TADPOLE_CANDLE_INTERVALS) {
    layer.candleIntervals = splitList(env.TADPOLE_CANDLE_INTERVALS, 'TADPOLE_CANDLE_INTERVALS');
  }
  if (env.TADPOLE_SUBSCRIPTION_LIMIT) layer.subscriptionLimit = env.TADPOLE_SUBSCRIPTION_LIMIT;
  if (env.TADPOLE_SETTLE_MS) layer.settleMs = env.TADPOLE_SETTLE_MS;
  if (env.TADPOLE_RECONNECT_MAX_ATTEMPTS) {
    layer.reconnectMaxAttempts = env.TADPOLE_RECONNECT_MAX_ATTEMPTS;
  }
  if (env.TADPOLE_RECONNECT_INITIAL_DELAY_MS) {
    layer.reconnectInitialDelayMs = env.TADPOLE_RECONNECT_INITIAL_DELAY_MS;
  }
  if (env.TADPOLE_RECONNECT_MAX_DELAY_MS) {
    layer.reconnectMaxDelayMs = env.TADPOLE_RECONNECT_MAX_DELAY_MS;
  }
  if (env.TADPOLE_RECONNECT_JITTER_RATIO) {
    layer.reconnectJitterRatio = env.TADPOLE_RECONNECT_JITTER_RATIO;
  }
  if (env.TADPOLE_RECONNECT_FAILOVER_AFTER) {
    layer.reconnectFailoverAfter = env.TADPOLE_RECONNECT_FAILOVER_AFTER;
  }
  if (env.TADPOLE_LOG_LEVEL) layer.logLevel = env.TADPOLE_LOG_LEVEL;
  if (env.TADPOLE_OUTPUT_FORMAT) layer.outputFormat = env.TADPOLE_OUTPUT_FORMAT;
  if (env.TADPOLE_CONFIG) layer.configPath = env.TADPOLE_CONFIG;
  return layer;
}

function takeFlagValue(argv: readonly string[], index: number, flag: string): string {
  const current = argv[index];
  if (!current) {
    fail(`Missing value for ${flag}`);
  }
  if (current.startsWith('--') && current.includes('=')) {
    const value = current.slice(current.indexOf('=') + 1);
    if (!value) fail(`Missing value for ${flag}`);
    return value;
  }
  const next = argv[index + 1];
  if (!next || next.startsWith('--')) {
    fail(`Missing value for ${flag}`);
  }
  return next;
}

function layerFromArgv(argv: readonly string[]): PartialLayer {
  const layer: PartialLayer = {};
  const pools: string[] = [];
  const intervals: string[] = [];
  let jsonFlag = false;
  let explicitFormat: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token || !token.startsWith('--')) continue;
    const flag = token.includes('=') ? token.slice(0, token.indexOf('=')) : token;
    const consume = (): string => {
      const value = takeFlagValue(argv, i, flag);
      if (!token.includes('=')) i += 1;
      return value;
    };

    switch (flag) {
      case '--config':
        layer.configPath = consume();
        break;
      case '--pool':
        pools.push(consume());
        break;
      case '--pools':
        pools.push(...splitList(consume(), 'pools'));
        break;
      case '--base-mint':
        layer.baseMint = consume();
        break;
      case '--quote-mint':
        layer.quoteMint = consume();
        break;
      case '--commitment':
        layer.commitment = consume();
        break;
      case '--candle-interval':
        intervals.push(consume());
        break;
      case '--candle-intervals':
        intervals.push(...splitList(consume(), 'candle intervals'));
        break;
      case '--subscription-limit':
        layer.subscriptionLimit = consume();
        break;
      case '--settle-ms':
        layer.settleMs = consume();
        break;
      case '--reconnect-max-attempts':
        layer.reconnectMaxAttempts = consume();
        break;
      case '--reconnect-initial-delay-ms':
        layer.reconnectInitialDelayMs = consume();
        break;
      case '--reconnect-max-delay-ms':
        layer.reconnectMaxDelayMs = consume();
        break;
      case '--reconnect-jitter-ratio':
        layer.reconnectJitterRatio = consume();
        break;
      case '--reconnect-failover-after':
        layer.reconnectFailoverAfter = consume();
        break;
      case '--log-level':
        layer.logLevel = consume();
        break;
      case '--output-format':
      case '--format':
        explicitFormat = consume();
        break;
      case '--json':
        jsonFlag = true;
        break;
      case '--rpc-url':
      case '--rpc-fallback-url':
        fail('RPC URLs and API keys must come from environment variables, not CLI flags');
        break;
      default:
        break;
    }
  }

  if (pools.length > 0) layer.pools = pools;
  if (intervals.length > 0) layer.candleIntervals = intervals;
  if (jsonFlag && explicitFormat !== undefined && explicitFormat !== 'ndjson') {
    fail('Invalid output format: --json conflicts with --format');
  }
  if (jsonFlag) {
    layer.outputFormat = 'ndjson';
  } else if (explicitFormat !== undefined) {
    layer.outputFormat = explicitFormat;
  }
  return layer;
}

function pick<T>(cli: T | undefined, env: T | undefined, file: T | undefined, fallback: T): T {
  if (cli !== undefined) return cli;
  if (env !== undefined) return env;
  if (file !== undefined) return file;
  return fallback;
}

function resolveConfigPath(
  cliPath: string | undefined,
  envPath: string | undefined,
  cwd: string,
  readFile: (path: string) => string,
): { path: string | undefined; contents: string | undefined } {
  const explicit = cliPath ?? envPath;
  if (explicit) {
    const path = resolve(cwd, explicit);
    try {
      return { path, contents: readFile(path) };
    } catch {
      fail(`Unable to read config file ${path}`);
    }
  }
  for (const name of DEFAULT_CONFIG_FILENAMES) {
    const path = resolve(cwd, name);
    try {
      return { path, contents: readFile(path) };
    } catch {
      continue;
    }
  }
  return { path: undefined, contents: undefined };
}

export function loadTadpoleConfig(input: ConfigInput = {}): TadpoleConfig {
  const argv = input.argv ?? [];
  const env = input.env ?? {};
  const cwd = input.cwd ?? process.cwd();
  const readFile = input.readFile ?? ((path: string) => readFileSync(path, 'utf8'));

  const cli = layerFromArgv(argv);
  const envLayer = layerFromEnv(env);
  const resolvedFile = resolveConfigPath(cli.configPath, envLayer.configPath, cwd, readFile);
  const fileLayer = resolvedFile.contents
    ? layerFromFile(readJsonObject(resolvedFile.contents, resolvedFile.path ?? 'config'))
    : {};

  const poolStrings = pick(cli.pools, envLayer.pools, fileLayer.pools, []);
  const pools = poolStrings.map((value, index) => parseAddress(value, `pool[${index}]`));

  const baseMintRaw = pick(cli.baseMint, envLayer.baseMint, fileLayer.baseMint, undefined);
  const quoteMintRaw = pick(cli.quoteMint, envLayer.quoteMint, fileLayer.quoteMint, undefined);

  const commitmentRaw = pick(
    cli.commitment,
    envLayer.commitment,
    fileLayer.commitment,
    DEFAULTS.commitment,
  );
  if (!COMMITMENTS.has(commitmentRaw as Commitment)) {
    fail(`Invalid commitment: ${commitmentRaw}`);
  }

  const candleIntervals = pick(
    cli.candleIntervals,
    envLayer.candleIntervals,
    fileLayer.candleIntervals,
    [...DEFAULTS.candleIntervals],
  );
  if (candleIntervals.length === 0) {
    fail('Invalid candle intervals: at least one interval is required');
  }
  for (const interval of candleIntervals) {
    if (!CANDLE_INTERVAL.test(interval)) {
      fail(`Invalid candle interval: ${interval}`);
    }
  }

  const subscriptionLimit = parsePositiveInt(
    pick(
      cli.subscriptionLimit,
      envLayer.subscriptionLimit,
      fileLayer.subscriptionLimit,
      DEFAULTS.subscriptionLimit,
    ),
    'subscription limit',
    1024,
  );

  const settleMs = parseNonNegativeInt(
    pick(cli.settleMs, envLayer.settleMs, fileLayer.settleMs, DEFAULTS.settleMs),
    'settle window',
    MAX_SETTLE_MS,
  );

  const reconnect: ReconnectConfig = {
    maxAttempts: parsePositiveInt(
      pick(
        cli.reconnectMaxAttempts,
        envLayer.reconnectMaxAttempts,
        fileLayer.reconnectMaxAttempts,
        DEFAULTS.reconnect.maxAttempts,
      ),
      'reconnect max attempts',
      32,
    ),
    initialDelayMs: parsePositiveInt(
      pick(
        cli.reconnectInitialDelayMs,
        envLayer.reconnectInitialDelayMs,
        fileLayer.reconnectInitialDelayMs,
        DEFAULTS.reconnect.initialDelayMs,
      ),
      'reconnect initial delay',
    ),
    maxDelayMs: parsePositiveInt(
      pick(
        cli.reconnectMaxDelayMs,
        envLayer.reconnectMaxDelayMs,
        fileLayer.reconnectMaxDelayMs,
        DEFAULTS.reconnect.maxDelayMs,
      ),
      'reconnect max delay',
    ),
    jitterRatio: parseNonNegativeNumber(
      pick(
        cli.reconnectJitterRatio,
        envLayer.reconnectJitterRatio,
        fileLayer.reconnectJitterRatio,
        DEFAULTS.reconnect.jitterRatio,
      ),
      'reconnect jitter ratio',
      1,
    ),
    failoverAfter: parsePositiveInt(
      pick(
        cli.reconnectFailoverAfter,
        envLayer.reconnectFailoverAfter,
        fileLayer.reconnectFailoverAfter,
        DEFAULTS.reconnect.failoverAfter,
      ),
      'reconnect failover threshold',
      32,
    ),
  };
  if (reconnect.maxDelayMs < reconnect.initialDelayMs) {
    fail('Invalid reconnect delays: max delay must be >= initial delay');
  }

  const logLevelRaw = pick(cli.logLevel, envLayer.logLevel, fileLayer.logLevel, DEFAULTS.logLevel);
  if (!LOG_LEVELS.has(logLevelRaw as LogLevel)) {
    fail(`Invalid log level: ${logLevelRaw}`);
  }

  const outputFormatRaw = pick(
    cli.outputFormat,
    envLayer.outputFormat,
    fileLayer.outputFormat,
    DEFAULTS.outputFormat,
  );
  if (!OUTPUT_FORMATS.has(outputFormatRaw as OutputFormat)) {
    fail(`Invalid output format: ${outputFormatRaw}`);
  }
  if (argv.includes('--json') && outputFormatRaw !== 'ndjson') {
    fail('Invalid output format: --json conflicts with --format');
  }

  const primaryUrl = parseHttpUrl(env.TADPOLE_RPC_URL || env.RPC_URL || DEFAULT_RPC_URL, 'RPC URL');
  const fallbackRaw = env.TADPOLE_RPC_FALLBACK_URL;
  const fallbackUrl = fallbackRaw ? parseHttpUrl(fallbackRaw, 'fallback RPC URL') : undefined;

  return {
    pools,
    baseMint: baseMintRaw === undefined ? undefined : parseAddress(baseMintRaw, 'base mint'),
    quoteMint: quoteMintRaw === undefined ? undefined : parseAddress(quoteMintRaw, 'quote mint'),
    commitment: commitmentRaw as Commitment,
    candleIntervals,
    subscriptionLimit,
    settleMs,
    reconnect,
    logLevel: logLevelRaw as LogLevel,
    outputFormat: outputFormatRaw as OutputFormat,
    rpc: { primaryUrl, fallbackUrl },
    configPath: resolvedFile.path,
  };
}
