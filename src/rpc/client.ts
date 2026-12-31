// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import {
  createDefaultRpcSubscriptionsTransport,
  createDefaultRpcTransport,
  createDefaultSolanaRpcSubscriptionsChannelCreator,
  createSolanaRpcFromTransport,
  createSolanaRpcSubscriptionsFromTransport,
  type Address,
  type Commitment,
  type RpcTransport,
  type RpcSubscriptionsTransport,
} from '@solana/kit';
import type { TadpoleConfig } from '../config.js';
import type { ProviderSwitchEvent, RpcProviderId } from '../types.js';
import { computeBackoffMs } from './backoff.js';
import { systemClock, type Clock } from './clock.js';
import { classifyReadError, isAbortError, RpcReadError } from './errors.js';

export type AccountInfoResult = {
  readonly slot: bigint;
  readonly lamports: bigint;
  readonly owner: Address;
  readonly executable: boolean;
  readonly data: Uint8Array;
};

export type MultipleAccountsResult = {
  readonly slot: bigint;
  readonly accounts: ReadonlyArray<AccountInfoResult | null>;
};

export type AccountNotification = {
  readonly slot: bigint;
  readonly account: AccountInfoResult | null;
};

export type SubscriptionConnection = {
  subscribeAccount(
    account: Address,
    options?: { abortSignal?: AbortSignal },
  ): Promise<AsyncIterable<AccountNotification>>;
  subscribeSlots(options?: { abortSignal?: AbortSignal }): Promise<AsyncIterable<bigint>>;
};

export type HttpTransportFactory = (url: string) => RpcTransport;
export type SubscriptionTransportFactory = (url: string) => RpcSubscriptionsTransport;

export type ReadOnlyRpcDeps = {
  readonly clock?: Clock;
  readonly createHttpTransport?: HttpTransportFactory;
  readonly createSubscriptionTransport?: SubscriptionTransportFactory;
};

export type ReadOnlyRpc = {
  getAccountInfo(
    account: Address,
    options?: { abortSignal?: AbortSignal },
  ): Promise<AccountInfoResult | null>;
  getMultipleAccounts(
    accounts: readonly Address[],
    options?: { abortSignal?: AbortSignal },
  ): Promise<MultipleAccountsResult>;
  ping(options?: { abortSignal?: AbortSignal }): Promise<void>;
  subscribeAccount(
    account: Address,
    options?: { abortSignal?: AbortSignal },
  ): AsyncIterable<AccountInfoResult>;
  openSubscriptionConnection(abortSignal: AbortSignal): SubscriptionConnection;
  reportFailure(reason: string): void;
  onSwitch(listener: (event: ProviderSwitchEvent) => void): () => void;
  currentProvider(): RpcProviderId;
  close(): void;
};

type ProviderState = {
  active: RpcProviderId;
  consecutiveFailures: number;
};

type RpcAccountValue = {
  readonly lamports: number | bigint;
  readonly owner: Address;
  readonly executable: boolean;
  readonly data: unknown;
};

function toWsUrl(httpUrl: string): string {
  const parsed = new URL(httpUrl);
  parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return parsed.toString();
}

function defaultHttpTransport(url: string): RpcTransport {
  return createDefaultRpcTransport({ url });
}

function defaultSubscriptionTransport(url: string): RpcSubscriptionsTransport {
  return createDefaultRpcSubscriptionsTransport({
    createChannel: createDefaultSolanaRpcSubscriptionsChannelCreator({ url: toWsUrl(url) }),
  });
}

function decodeAccountData(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) {
    return data;
  }
  if (Array.isArray(data) && typeof data[0] === 'string') {
    return Uint8Array.from(Buffer.from(data[0], 'base64'));
  }
  if (typeof data === 'string') {
    return Uint8Array.from(Buffer.from(data, 'base64'));
  }
  return new Uint8Array();
}

function combineSignals(signals: readonly AbortSignal[]): AbortSignal {
  const live = signals.filter((signal) => signal);
  if (live.length === 1) {
    const only = live[0];
    if (only) return only;
  }
  return AbortSignal.any([...live]);
}

function toAccountInfo(slot: bigint, value: RpcAccountValue): AccountInfoResult {
  return {
    slot,
    lamports: BigInt(value.lamports),
    owner: value.owner,
    executable: value.executable,
    data: decodeAccountData(value.data),
  };
}

export function createReadOnlyRpc(config: TadpoleConfig, deps: ReadOnlyRpcDeps = {}): ReadOnlyRpc {
  const clock = deps.clock ?? systemClock;
  const createHttpTransport = deps.createHttpTransport ?? defaultHttpTransport;
  const createSubscriptionTransport =
    deps.createSubscriptionTransport ?? defaultSubscriptionTransport;

  const urls: Record<RpcProviderId, string | undefined> = {
    primary: config.rpc.primaryUrl,
    fallback: config.rpc.fallbackUrl,
  };

  const state: ProviderState = {
    active: 'primary',
    consecutiveFailures: 0,
  };
  const listeners = new Set<(event: ProviderSwitchEvent) => void>();
  const closed = new AbortController();

  function currentUrl(): string {
    const url = urls[state.active];
    if (!url) {
      throw new RpcReadError('No RPC URL configured for the active provider', { retryable: false });
    }
    return url;
  }

  function emitSwitch(from: RpcProviderId, to: RpcProviderId, reason: string): void {
    const event: ProviderSwitchEvent = {
      type: 'providerSwitch',
      version: 1,
      pool: null,
      venue: null,
      slot: null,
      tsMs: clock.now(),
      from,
      to,
      reason,
    };
    for (const listener of listeners) {
      listener(event);
    }
  }

  function noteSuccess(): void {
    state.consecutiveFailures = 0;
  }

  function noteFailure(reason: string): void {
    state.consecutiveFailures += 1;
    if (
      state.active === 'primary' &&
      urls.fallback &&
      state.consecutiveFailures >= config.reconnect.failoverAfter
    ) {
      state.active = 'fallback';
      state.consecutiveFailures = 0;
      emitSwitch('primary', 'fallback', reason);
    }
  }

  async function withRetry<T>(
    callerSignal: AbortSignal | undefined,
    run: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    let lastError: RpcReadError | undefined;
    for (let attempt = 0; attempt < config.reconnect.maxAttempts; attempt += 1) {
      if (closed.signal.aborted || callerSignal?.aborted) {
        throw new RpcReadError('RPC request aborted', { retryable: false });
      }
      const attemptController = new AbortController();
      const signal = combineSignals(
        [closed.signal, attemptController.signal, callerSignal].filter(
          (value): value is AbortSignal => value !== undefined,
        ),
      );
      try {
        const result = await run(signal);
        noteSuccess();
        return result;
      } catch (error) {
        attemptController.abort();
        if (isAbortError(error) || callerSignal?.aborted || closed.signal.aborted) {
          throw new RpcReadError('RPC request aborted', { retryable: false, cause: error });
        }
        const classified = classifyReadError(error, clock.now());
        lastError = classified;
        noteFailure(classified.message);
        const lastAttempt = attempt === config.reconnect.maxAttempts - 1;
        if (!classified.retryable || lastAttempt) {
          throw classified;
        }
        const retryAfter = classified.retryAfterMs;
        const delay =
          retryAfter ??
          computeBackoffMs({
            attempt,
            initialDelayMs: config.reconnect.initialDelayMs,
            maxDelayMs: config.reconnect.maxDelayMs,
            jitterRatio: config.reconnect.jitterRatio,
            random: clock.random(),
          });
        await clock.sleep(delay, callerSignal ?? closed.signal);
      }
    }
    throw lastError ?? new RpcReadError('RPC read failed', { retryable: false });
  }

  function rpcForActiveProvider() {
    return createSolanaRpcFromTransport(createHttpTransport(currentUrl()));
  }

  async function getAccountInfo(
    account: Address,
    options?: { abortSignal?: AbortSignal },
  ): Promise<AccountInfoResult | null> {
    return withRetry(options?.abortSignal, async (signal) => {
      const response = await rpcForActiveProvider()
        .getAccountInfo(account, {
          commitment: config.commitment as Commitment,
          encoding: 'base64',
        })
        .send({ abortSignal: signal });
      if (!response.value) {
        return null;
      }
      return toAccountInfo(BigInt(response.context.slot), response.value);
    });
  }

  async function getMultipleAccounts(
    accounts: readonly Address[],
    options?: { abortSignal?: AbortSignal },
  ): Promise<MultipleAccountsResult> {
    return withRetry(options?.abortSignal, async (signal) => {
      const response = await rpcForActiveProvider()
        .getMultipleAccounts([...accounts], {
          commitment: config.commitment as Commitment,
          encoding: 'base64',
        })
        .send({ abortSignal: signal });
      const slot = BigInt(response.context.slot);
      return {
        slot,
        accounts: response.value.map((value) => (value ? toAccountInfo(slot, value) : null)),
      };
    });
  }

  async function ping(options?: { abortSignal?: AbortSignal }): Promise<void> {
    await withRetry(options?.abortSignal, async (signal) => {
      await rpcForActiveProvider()
        .getSlot({ commitment: config.commitment as Commitment })
        .send({ abortSignal: signal });
    });
  }

  async function* subscribeAccount(
    account: Address,
    options?: { abortSignal?: AbortSignal },
  ): AsyncIterable<AccountInfoResult> {
    while (!closed.signal.aborted && !options?.abortSignal?.aborted) {
      const attemptController = new AbortController();
      const signal = combineSignals(
        [closed.signal, attemptController.signal, options?.abortSignal].filter(
          (value): value is AbortSignal => value !== undefined,
        ),
      );
      try {
        const subscriptions = createSolanaRpcSubscriptionsFromTransport(
          createSubscriptionTransport(currentUrl()),
        );
        const notifications = await subscriptions
          .accountNotifications(account, {
            commitment: config.commitment as Commitment,
            encoding: 'base64',
          })
          .subscribe({ abortSignal: signal });
        noteSuccess();
        for await (const notification of notifications) {
          if (!notification.value) {
            continue;
          }
          yield toAccountInfo(BigInt(notification.context.slot), notification.value);
        }
        return;
      } catch (error) {
        attemptController.abort();
        if (isAbortError(error) || options?.abortSignal?.aborted || closed.signal.aborted) {
          return;
        }
        const classified = classifyReadError(error, clock.now());
        noteFailure(classified.message);
        if (!classified.retryable) {
          throw classified;
        }
        const delay =
          classified.retryAfterMs ??
          computeBackoffMs({
            attempt: Math.min(state.consecutiveFailures, config.reconnect.maxAttempts),
            initialDelayMs: config.reconnect.initialDelayMs,
            maxDelayMs: config.reconnect.maxDelayMs,
            jitterRatio: config.reconnect.jitterRatio,
            random: clock.random(),
          });
        await clock.sleep(delay, options?.abortSignal ?? closed.signal);
      }
    }
  }

  function openSubscriptionConnection(abortSignal: AbortSignal): SubscriptionConnection {
    const subscriptions = createSolanaRpcSubscriptionsFromTransport(
      createSubscriptionTransport(currentUrl()),
    );
    const connectionSignal = combineSignals([closed.signal, abortSignal]);

    return {
      async subscribeAccount(account, options) {
        const signal = options?.abortSignal
          ? combineSignals([connectionSignal, options.abortSignal])
          : connectionSignal;
        const notifications = await subscriptions
          .accountNotifications(account, {
            commitment: config.commitment as Commitment,
            encoding: 'base64',
          })
          .subscribe({ abortSignal: signal });
        return {
          async *[Symbol.asyncIterator]() {
            for await (const notification of notifications) {
              const slot = BigInt(notification.context.slot);
              yield {
                slot,
                account: notification.value ? toAccountInfo(slot, notification.value) : null,
              };
            }
          },
        };
      },
      async subscribeSlots(options) {
        const signal = options?.abortSignal
          ? combineSignals([connectionSignal, options.abortSignal])
          : connectionSignal;
        const notifications = await subscriptions.slotNotifications().subscribe({
          abortSignal: signal,
        });
        return {
          async *[Symbol.asyncIterator]() {
            for await (const notification of notifications) {
              yield BigInt(notification.slot);
            }
          },
        };
      },
    };
  }

  return {
    getAccountInfo,
    getMultipleAccounts,
    ping,
    subscribeAccount,
    openSubscriptionConnection,
    reportFailure(reason) {
      noteFailure(reason);
    },
    onSwitch(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    currentProvider() {
      return state.active;
    },
    close() {
      closed.abort();
    },
  };
}
