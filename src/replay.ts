// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { readFileSync } from 'node:fs';
import type { Address, RpcSubscriptionsTransport, RpcTransport } from '@solana/kit';
import { decodeAccountData, parseRecordText, RecordError } from './record.js';
import type { VirtualClock } from './virtualClock.js';
import type {
  RecordAccountValue,
  RecordEvent,
  RecordFile,
  RecordHeader,
  RecordSnapshot,
} from './types.js';

export type ReplayAccount = {
  owner: Address;
  data: Uint8Array;
  lamports: bigint;
  executable: boolean;
};

type ChannelListener = (data: unknown) => void;

type ReplayChannel = {
  on(event: string, handler: ChannelListener): () => void;
  send(message: { id?: string; method?: string; params?: unknown[] }): Promise<void>;
  emitAccount(account: Address, slot: number, value: ReplayAccount | null): void;
  emitSlot(slot: number): void;
  close(): void;
};

export type ReplayTransport = {
  readonly header: RecordHeader;
  readonly events: readonly RecordEvent[];
  slot: number;
  accounts: Map<string, ReplayAccount>;
  createHttpTransport(url: string): RpcTransport;
  createSubscriptionTransport(url: string): RpcSubscriptionsTransport;
  applySnapshot(snapshot: RecordSnapshot): void;
  emitAccountUpdate(event: Extract<RecordEvent, { type: 'accountUpdate' }>): void;
  emitSlot(slot: number): void;
  disconnect(reason?: string): void;
  close(): void;
};

function encodeAccount(account: ReplayAccount) {
  return {
    lamports: Number(account.lamports),
    owner: account.owner,
    executable: account.executable,
    data: [Buffer.from(account.data).toString('base64'), 'base64'],
    rentEpoch: 0,
    space: account.data.length,
  };
}

function toReplayAccount(value: RecordAccountValue): ReplayAccount {
  return {
    owner: value.owner,
    data: decodeAccountData(value.data),
    lamports: BigInt(value.lamports),
    executable: value.executable,
  };
}

export function loadRecordFile(path: string): RecordFile {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new RecordError(`Unable to read record file ${path}`);
  }
  return parseRecordText(text);
}

export function createReplayTransport(record: RecordFile, _clock: VirtualClock): ReplayTransport {
  const accounts = new Map<string, ReplayAccount>();
  const channels: ReplayChannel[] = [];
  const snapshotQueue = record.events.filter(
    (event): event is RecordSnapshot => event.type === 'snapshot',
  );
  let snapshotIndex = 0;
  let slot = 0;
  let closed = false;

  function nextSnapshot(method: RecordSnapshot['method'], keys: readonly string[]): RecordSnapshot {
    const snapshot = snapshotQueue[snapshotIndex];
    if (!snapshot) {
      throw new RecordError(`Replay is missing a ${method} snapshot`);
    }
    if (snapshot.method !== method) {
      throw new RecordError(`Replay expected ${snapshot.method} snapshot but received ${method}`);
    }
    if (snapshot.accounts.length !== keys.length) {
      throw new RecordError(`Replay ${method} account list does not match the recording`);
    }
    for (let index = 0; index < keys.length; index += 1) {
      if (snapshot.accounts[index] !== keys[index]) {
        throw new RecordError(`Replay ${method} account list does not match the recording`);
      }
    }
    snapshotIndex += 1;
    applySnapshot(snapshot);
    return snapshot;
  }

  function applySnapshot(snapshot: RecordSnapshot): void {
    slot = Math.max(slot, snapshot.slot);
    snapshot.accounts.forEach((account, index) => {
      const value = snapshot.values[index] ?? null;
      if (!value) {
        accounts.delete(account);
        return;
      }
      accounts.set(account, toReplayAccount(value));
    });
  }

  const transport: ReplayTransport = {
    header: record.header,
    events: record.events,
    get slot() {
      return slot;
    },
    set slot(value: number) {
      slot = value;
    },
    accounts,
    applySnapshot,
    emitAccountUpdate(event) {
      slot = Math.max(slot, event.slot);
      const value: ReplayAccount = {
        owner: event.owner,
        data: decodeAccountData(event.data),
        lamports: BigInt(event.lamports),
        executable: event.executable,
      };
      accounts.set(event.account, value);
      for (const channel of channels) {
        channel.emitAccount(event.account, event.slot, value);
      }
    },
    emitSlot(nextSlot) {
      slot = Math.max(slot, nextSlot);
      for (const channel of channels) {
        channel.emitSlot(slot);
      }
    },
    disconnect() {
      for (const channel of [...channels]) {
        channel.close();
      }
    },
    close() {
      closed = true;
      for (const channel of [...channels]) {
        channel.close();
      }
    },
    createHttpTransport() {
      return (async ({ payload }) => {
        if (closed) {
          throw new RecordError('Replay transport is closed');
        }
        const body = payload as { id?: string; method: string; params: unknown[] };
        const id = body.id ?? '1';
        if (body.method === 'getSlot') {
          return { jsonrpc: '2.0', id, result: slot };
        }
        if (body.method === 'getAccountInfo') {
          const account = String(body.params[0]);
          const snapshot = nextSnapshot('getAccountInfo', [account]);
          const value = snapshot.values[0];
          return {
            jsonrpc: '2.0',
            id,
            result: {
              context: { slot: snapshot.slot },
              value: value ? encodeAccount(toReplayAccount(value)) : null,
            },
          };
        }
        if (body.method === 'getMultipleAccounts') {
          const keys = (body.params[0] as string[]) ?? [];
          const snapshot = nextSnapshot('getMultipleAccounts', keys);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              context: { slot: snapshot.slot },
              value: snapshot.values.map((value) =>
                value ? encodeAccount(toReplayAccount(value)) : null,
              ),
            },
          };
        }
        throw new RecordError(`Replay does not support RPC method ${body.method}`);
      }) as RpcTransport;
    },
    createSubscriptionTransport() {
      const channel = createReplayChannel(transport, channels);
      channels.push(channel);
      return (async (plan: {
        signal: AbortSignal;
        execute: (config: { channel: unknown; signal: AbortSignal }) => Promise<unknown>;
      }) => {
        const onAbort = (): void => {
          channel.close();
        };
        plan.signal.addEventListener('abort', onAbort, { once: true });
        try {
          return await plan.execute({ channel, signal: plan.signal });
        } finally {
          plan.signal.removeEventListener('abort', onAbort);
        }
      }) as RpcSubscriptionsTransport;
    },
  };

  return transport;
}

function createReplayChannel(transport: ReplayTransport, channels: ReplayChannel[]): ReplayChannel {
  const listeners: Record<string, ChannelListener[]> = {
    message: [],
    error: [],
  };
  const subscriptions = new Map<number, { kind: 'account' | 'slot'; account?: Address }>();
  let nextSub = 1;
  let closed = false;

  function emit(message: unknown): void {
    for (const handler of listeners.message ?? []) {
      handler(message);
    }
  }

  const channel: ReplayChannel = {
    on(event, handler) {
      listeners[event] ??= [];
      listeners[event].push(handler);
      return () => undefined;
    },
    async send(message) {
      if (closed) throw new Error('channel closed');
      const method = message.method ?? '';
      const reply = (result: unknown): void => {
        setTimeout(() => emit({ id: message.id, jsonrpc: '2.0', result }), 0);
      };
      if (method === 'accountSubscribe') {
        const account = String(message.params?.[0]) as Address;
        const id = nextSub;
        nextSub += 1;
        subscriptions.set(id, { kind: 'account', account });
        reply(id);
        return;
      }
      if (method === 'slotSubscribe') {
        const id = nextSub;
        nextSub += 1;
        subscriptions.set(id, { kind: 'slot' });
        reply(id);
        return;
      }
      if (method === 'accountUnsubscribe' || method === 'slotUnsubscribe') {
        const id = Number(message.params?.[0]);
        subscriptions.delete(id);
        reply(true);
        return;
      }
      reply(0);
    },
    emitAccount(account, slot, value) {
      for (const [id, sub] of subscriptions) {
        if (sub.kind !== 'account' || sub.account !== account) continue;
        emit({
          jsonrpc: '2.0',
          method: 'accountNotification',
          params: {
            subscription: id,
            result: {
              context: { slot },
              value: value ? encodeAccount(value) : null,
            },
          },
        });
      }
    },
    emitSlot(slot) {
      for (const [id, sub] of subscriptions) {
        if (sub.kind !== 'slot') continue;
        emit({
          jsonrpc: '2.0',
          method: 'slotNotification',
          params: {
            subscription: id,
            result: { parent: slot - 1, root: slot - 1, slot },
          },
        });
      }
    },
    close() {
      if (closed) return;
      closed = true;
      const index = channels.indexOf(channel);
      if (index >= 0) channels.splice(index, 1);
      for (const handler of listeners.error ?? []) {
        handler(new Error('channel closed'));
      }
    },
  };
  void transport;
  return channel;
}
