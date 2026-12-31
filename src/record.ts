// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { address, isAddress, type Address } from '@solana/kit';
import { redactText, redactUnknown } from './redact.js';
import type { Clock } from './rpc/clock.js';
import type {
  AccountInfoResult,
  AccountNotification,
  ReadOnlyRpc,
  SubscriptionConnection,
} from './rpc/client.js';
import type {
  ProviderSwitchEvent,
  RecordAccountUpdate,
  RecordAccountValue,
  RecordDisconnect,
  RecordEvent,
  RecordFile,
  RecordHeader,
  RecordLifecycleEvent,
  RecordProviderSwitch,
  RecordReconnect,
  RecordSlot,
  RecordSnapshot,
  RpcProviderId,
} from './types.js';
import { relatedPoolAccounts } from './venues/related.js';

export const RECORD_FORMAT = 'tadpole-record' as const;
export const RECORD_VERSION = 1 as const;
export const RECORD_EXIT_CODE = 4 as const;

export class RecordError extends Error {
  override readonly name = 'RecordError';
  readonly exitCode = RECORD_EXIT_CODE;

  constructor(message: string) {
    super(redactText(message));
  }
}

export type RecorderOptions = {
  readonly clock: Clock;
  readonly tadpoleVersion: string;
  readonly created?: string;
  readonly path?: string;
};

export type Recorder = {
  header(): RecordHeader;
  events(): readonly RecordEvent[];
  toNdjson(): string;
  writeAccountUpdate(update: Omit<RecordAccountUpdate, 'type' | 'tsMs'> & { tsMs?: number }): void;
  writeSnapshot(snapshot: Omit<RecordSnapshot, 'type' | 'tsMs'> & { tsMs?: number }): void;
  writeSlot(slot: Omit<RecordSlot, 'type' | 'tsMs'> & { tsMs?: number }): void;
  writeDisconnect(reason: string, tsMs?: number): void;
  writeReconnect(tsMs?: number): void;
  writeProviderSwitch(
    event: Pick<RecordProviderSwitch, 'from' | 'to' | 'reason'> & { tsMs?: number },
  ): void;
  writeLifecycle(event: RecordLifecycleEvent): void;
  close(): void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RecordError(`Record ${label} is missing or invalid`);
  }
  return value;
}

function requireNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RecordError(`Record ${label} is missing or invalid`);
  }
  return value;
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new RecordError(`Record ${label} is missing or invalid`);
  }
  return value;
}

function requireAddress(value: unknown, label: string): Address {
  const text = requireString(value, label);
  if (!isAddress(text)) {
    throw new RecordError(`Record ${label} is not a valid address`);
  }
  return address(text);
}

function requireLamports(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9]+$/.test(value)) {
    throw new RecordError('Record lamports must be an integer string');
  }
  return value;
}

function parseAccountValue(value: unknown, label: string): RecordAccountValue | null {
  if (value === null) return null;
  if (!isRecord(value)) {
    throw new RecordError(`Record ${label} is invalid`);
  }
  return {
    owner: requireAddress(value.owner, `${label}.owner`),
    lamports: requireLamports(value.lamports),
    executable: requireBoolean(value.executable, `${label}.executable`),
    data: requireString(value.data, `${label}.data`),
  };
}

function parseHeader(value: unknown): RecordHeader {
  if (!isRecord(value)) {
    throw new RecordError('Record header is invalid');
  }
  if (value.format !== RECORD_FORMAT) {
    throw new RecordError('Record header format must be tadpole-record');
  }
  if (value.version !== RECORD_VERSION) {
    throw new RecordError(`Unsupported record version: ${String(value.version)}`);
  }
  return {
    format: RECORD_FORMAT,
    version: RECORD_VERSION,
    created: requireString(value.created, 'created'),
    tadpoleVersion: requireString(value.tadpoleVersion, 'tadpoleVersion'),
  };
}

function parseProvider(value: unknown, label: string): RpcProviderId {
  if (value !== 'primary' && value !== 'fallback') {
    throw new RecordError(`Record ${label} must be primary or fallback`);
  }
  return value;
}

function parseEvent(value: unknown, lineNumber: number): RecordEvent {
  if (!isRecord(value) || typeof value.type !== 'string') {
    throw new RecordError(`Record line ${lineNumber} is invalid`);
  }
  const tsMs = requireNumber(value.tsMs, `line ${lineNumber} tsMs`);
  if (value.type === 'accountUpdate') {
    return {
      type: 'accountUpdate',
      tsMs,
      pool: requireAddress(value.pool, `line ${lineNumber} pool`),
      account: requireAddress(value.account, `line ${lineNumber} account`),
      owner: requireAddress(value.owner, `line ${lineNumber} owner`),
      slot: requireNumber(value.slot, `line ${lineNumber} slot`),
      lamports: requireLamports(value.lamports),
      executable: requireBoolean(value.executable, `line ${lineNumber} executable`),
      data: requireString(value.data, `line ${lineNumber} data`),
    };
  }
  if (value.type === 'snapshot') {
    if (value.method !== 'getAccountInfo' && value.method !== 'getMultipleAccounts') {
      throw new RecordError(`Record line ${lineNumber} snapshot method is invalid`);
    }
    if (!Array.isArray(value.accounts) || !Array.isArray(value.values)) {
      throw new RecordError(`Record line ${lineNumber} snapshot accounts are invalid`);
    }
    if (value.accounts.length !== value.values.length) {
      throw new RecordError(`Record line ${lineNumber} snapshot length mismatch`);
    }
    return {
      type: 'snapshot',
      tsMs,
      slot: requireNumber(value.slot, `line ${lineNumber} slot`),
      method: value.method,
      accounts: value.accounts.map((entry, index) =>
        requireAddress(entry, `line ${lineNumber} accounts[${index}]`),
      ),
      values: value.values.map((entry, index) =>
        parseAccountValue(entry, `line ${lineNumber} values[${index}]`),
      ),
    };
  }
  if (value.type === 'slot') {
    return {
      type: 'slot',
      tsMs,
      slot: requireNumber(value.slot, `line ${lineNumber} slot`),
    };
  }
  if (value.type === 'disconnect') {
    return {
      type: 'disconnect',
      tsMs,
      reason: requireString(value.reason, `line ${lineNumber} reason`),
    };
  }
  if (value.type === 'reconnect') {
    return { type: 'reconnect', tsMs };
  }
  if (value.type === 'providerSwitch') {
    return {
      type: 'providerSwitch',
      tsMs,
      from: parseProvider(value.from, `line ${lineNumber} from`),
      to: parseProvider(value.to, `line ${lineNumber} to`),
      reason: requireString(value.reason, `line ${lineNumber} reason`),
    };
  }
  if (value.type === 'closed' || value.type === 'migrated') {
    const event: RecordLifecycleEvent = {
      type: value.type,
      version: 1,
      pool: requireAddress(value.pool, `line ${lineNumber} pool`),
      venue:
        value.venue === null
          ? null
          : (requireString(
              value.venue,
              `line ${lineNumber} venue`,
            ) as RecordLifecycleEvent['venue']),
      slot: value.slot === null ? null : requireNumber(value.slot, `line ${lineNumber} slot`),
      tsMs,
      ...(typeof value.reason === 'string' ? { reason: value.reason } : {}),
      ...(typeof value.fromPool === 'string'
        ? { fromPool: requireAddress(value.fromPool, `line ${lineNumber} fromPool`) }
        : {}),
      ...(value.toPool === null
        ? { toPool: null }
        : typeof value.toPool === 'string'
          ? { toPool: requireAddress(value.toPool, `line ${lineNumber} toPool`) }
          : {}),
    };
    return event;
  }
  throw new RecordError(`Record line ${lineNumber} has unknown type ${value.type}`);
}

export function parseRecordText(text: string): RecordFile {
  if (text.trim().length === 0) {
    throw new RecordError('Record file is empty');
  }
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === '') {
    lines.pop();
  }
  if (lines.length === 0) {
    throw new RecordError('Record file is empty');
  }
  const parsedLines: unknown[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined || line.trim().length === 0) {
      throw new RecordError(`Record line ${index + 1} is empty`);
    }
    try {
      parsedLines.push(JSON.parse(line) as unknown);
    } catch {
      throw new RecordError(`Record line ${index + 1} is truncated or corrupt`);
    }
  }
  const header = parseHeader(parsedLines[0]);
  const events = parsedLines.slice(1).map((entry, index) => parseEvent(entry, index + 2));
  return { header, events };
}

function redactLine(value: unknown): string {
  return `${JSON.stringify(redactUnknown(value))}\n`;
}

function accountValue(info: AccountInfoResult): RecordAccountValue {
  return {
    owner: info.owner,
    lamports: info.lamports.toString(),
    executable: info.executable,
    data: Buffer.from(info.data).toString('base64'),
  };
}

export function createRecorder(options: RecorderOptions): Recorder {
  const created = options.created ?? new Date(options.clock.now()).toISOString();
  const headerValue: RecordHeader = {
    format: RECORD_FORMAT,
    version: RECORD_VERSION,
    created,
    tadpoleVersion: options.tadpoleVersion,
  };
  const recorded: RecordEvent[] = [];
  let closed = false;

  function push(event: RecordEvent): void {
    if (closed) return;
    recorded.push(redactUnknown(event) as RecordEvent);
  }

  const recorder: Recorder = {
    header() {
      return headerValue;
    },
    events() {
      return recorded;
    },
    toNdjson() {
      return redactLine(headerValue) + recorded.map((event) => redactLine(event)).join('');
    },
    writeAccountUpdate(update) {
      push({
        type: 'accountUpdate',
        tsMs: update.tsMs ?? options.clock.now(),
        pool: update.pool,
        account: update.account,
        owner: update.owner,
        slot: update.slot,
        lamports: update.lamports,
        executable: update.executable,
        data: update.data,
      });
    },
    writeSnapshot(snapshot) {
      push({
        type: 'snapshot',
        tsMs: snapshot.tsMs ?? options.clock.now(),
        slot: snapshot.slot,
        method: snapshot.method,
        accounts: snapshot.accounts,
        values: snapshot.values,
      });
    },
    writeSlot(slot) {
      push({
        type: 'slot',
        tsMs: slot.tsMs ?? options.clock.now(),
        slot: slot.slot,
      });
    },
    writeDisconnect(reason, tsMs) {
      const event: RecordDisconnect = {
        type: 'disconnect',
        tsMs: tsMs ?? options.clock.now(),
        reason,
      };
      push(event);
    },
    writeReconnect(tsMs) {
      const event: RecordReconnect = {
        type: 'reconnect',
        tsMs: tsMs ?? options.clock.now(),
      };
      push(event);
    },
    writeProviderSwitch(event) {
      const recordedSwitch: RecordProviderSwitch = {
        type: 'providerSwitch',
        tsMs: event.tsMs ?? options.clock.now(),
        from: event.from,
        to: event.to,
        reason: event.reason,
      };
      push(recordedSwitch);
    },
    writeLifecycle(event) {
      push(event);
    },
    close() {
      if (closed) return;
      closed = true;
      if (options.path) {
        mkdirSync(dirname(options.path), { recursive: true });
        writeFileSync(options.path, recorder.toNdjson(), 'utf8');
      }
    },
  };
  return recorder;
}

function poolForAccount(
  account: Address,
  watched: ReadonlySet<Address>,
  accounts: Map<Address, AccountInfoResult>,
): Address {
  if (watched.has(account)) return account;
  for (const pool of watched) {
    const info = accounts.get(pool);
    if (!info) continue;
    try {
      const related = relatedPoolAccounts(info.owner, info.data);
      if (related.accounts.includes(account)) return pool;
    } catch {
      continue;
    }
  }
  return account;
}

export function recordRpc(
  rpc: ReadOnlyRpc,
  recorder: Recorder,
  clock: Clock,
  watchedPools: readonly Address[],
): ReadOnlyRpc {
  const watched = new Set(watchedPools);
  const latest = new Map<Address, AccountInfoResult>();
  let connections = 0;

  function remember(account: Address, info: AccountInfoResult | null): void {
    if (info) latest.set(account, info);
    else latest.delete(account);
  }

  function writeNotification(account: Address, notification: AccountNotification): void {
    if (!notification.account) return;
    remember(account, notification.account);
    recorder.writeAccountUpdate({
      pool: poolForAccount(account, watched, latest),
      account,
      owner: notification.account.owner,
      slot: Number(notification.slot),
      lamports: notification.account.lamports.toString(),
      executable: notification.account.executable,
      data: Buffer.from(notification.account.data).toString('base64'),
    });
  }

  const stopSwitch = rpc.onSwitch((event: ProviderSwitchEvent) => {
    recorder.writeProviderSwitch({
      from: event.from,
      to: event.to,
      reason: event.reason,
      tsMs: event.tsMs,
    });
  });

  return {
    async getAccountInfo(account, options) {
      const info = await rpc.getAccountInfo(account, options);
      remember(account, info);
      recorder.writeSnapshot({
        slot: Number(info?.slot ?? 0n),
        method: 'getAccountInfo',
        accounts: [account],
        values: [info ? accountValue(info) : null],
      });
      return info;
    },
    async getMultipleAccounts(accounts, options) {
      const result = await rpc.getMultipleAccounts(accounts, options);
      accounts.forEach((account, index) => {
        remember(account, result.accounts[index] ?? null);
      });
      recorder.writeSnapshot({
        slot: Number(result.slot),
        method: 'getMultipleAccounts',
        accounts,
        values: result.accounts.map((info) => (info ? accountValue(info) : null)),
      });
      return result;
    },
    ping(options) {
      return rpc.ping(options);
    },
    subscribeAccount(account, options) {
      return rpc.subscribeAccount(account, options);
    },
    openSubscriptionConnection(abortSignal) {
      connections += 1;
      if (connections > 1) {
        recorder.writeReconnect(clock.now());
      }
      const inner = rpc.openSubscriptionConnection(abortSignal);
      let disconnected = false;
      const markDisconnect = (reason: string): void => {
        if (disconnected) return;
        disconnected = true;
        recorder.writeDisconnect(reason, clock.now());
      };
      abortSignal.addEventListener(
        'abort',
        () => {
          markDisconnect('subscription closed');
        },
        { once: true },
      );
      const connection: SubscriptionConnection = {
        async subscribeAccount(account, options) {
          const notifications = await inner.subscribeAccount(account, options);
          return {
            async *[Symbol.asyncIterator]() {
              try {
                for await (const notification of notifications) {
                  writeNotification(account, notification);
                  yield notification;
                }
              } catch (error) {
                markDisconnect(error instanceof Error ? error.message : 'subscription error');
                throw error;
              }
            },
          };
        },
        async subscribeSlots(options) {
          const slots = await inner.subscribeSlots(options);
          return {
            async *[Symbol.asyncIterator]() {
              try {
                for await (const slot of slots) {
                  recorder.writeSlot({ slot: Number(slot) });
                  yield slot;
                }
              } catch (error) {
                markDisconnect(error instanceof Error ? error.message : 'slot subscription error');
                throw error;
              }
            },
          };
        },
      };
      return connection;
    },
    reportFailure(reason) {
      rpc.reportFailure(reason);
    },
    onSwitch(listener) {
      return rpc.onSwitch(listener);
    },
    currentProvider() {
      return rpc.currentProvider();
    },
    close() {
      stopSwitch();
      rpc.close();
    },
  };
}

export function encodeAccountData(data: Uint8Array): string {
  return Buffer.from(data).toString('base64');
}

export function decodeAccountData(data: string): Uint8Array {
  return Uint8Array.from(Buffer.from(data, 'base64'));
}
