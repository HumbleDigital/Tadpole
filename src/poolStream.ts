// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import type { TadpoleConfig } from './config.js';
import type { Clock, TimerHandle } from './rpc/clock.js';
import type { AccountInfoResult, AccountNotification, ReadOnlyRpc } from './rpc/client.js';
import type {
  ClosedEvent,
  ErrorEvent,
  ErrorReason,
  GapEvent,
  MigratedEvent,
  PoolSnapshotEvent,
  ProviderSwitchEvent,
} from './types.js';
import { redactText } from './redact.js';
import { VenueError } from './venues/errors.js';
import type { SubscriptionHub } from './subscriptions.js';
import { createMintDecimalsCache } from './venues/mintCache.js';
import { migrationDestination, relatedPoolAccounts } from './venues/related.js';
import type { VenueRegistry } from './venues/registry.js';
import type { DecodeContext, PoolDecode } from './venues/types.js';

export type PoolStreamEvent =
  PoolSnapshotEvent | ClosedEvent | GapEvent | MigratedEvent | ProviderSwitchEvent | ErrorEvent;

export type PoolStreamOptions = {
  readonly rpc: ReadOnlyRpc;
  readonly hub: SubscriptionHub;
  readonly registry: VenueRegistry;
  readonly config: TadpoleConfig;
  readonly clock: Clock;
};

export type PoolStream = {
  watch(pools: readonly Address[]): Promise<void>;
  onEvent(listener: (event: PoolStreamEvent) => void): () => void;
  close(): void;
};

type CachedAccount = {
  slot: bigint;
  info: AccountInfoResult | null;
};

type BufferedUpdate = {
  readonly account: Address;
  readonly notification: AccountNotification;
};

type PoolPhase = 'syncing' | 'live' | 'closed' | 'migrated' | 'error';

type PoolWatch = {
  readonly pool: Address;
  phase: PoolPhase;
  venue: PoolSnapshotEvent['venue'] | undefined;
  required: Address[];
  readonly accounts: Map<Address, CachedAccount>;
  buffer: BufferedUpdate[];
  readonly unwatch: Array<() => void>;
  readonly watched: Set<Address>;
  syncing: boolean;
  lastPublishedSlot: number | undefined;
  pendingGap: boolean;
  settleTimer: TimerHandle | undefined;
};

export function createPoolStream(options: PoolStreamOptions): PoolStream {
  const listeners = new Set<(event: PoolStreamEvent) => void>();
  const pools = new Map<Address, PoolWatch>();
  const mintCache = createMintDecimalsCache({
    getAccountInfo: (account) => options.rpc.getAccountInfo(account),
  });
  let closed = false;

  const stopSwitch = options.rpc.onSwitch((event) => {
    emit(event);
  });
  const stopResync = options.hub.onResync(() => {
    for (const watch of pools.values()) {
      if (watch.phase === 'closed' || watch.phase === 'migrated' || watch.phase === 'error') {
        continue;
      }
      void syncPool(watch);
    }
  });

  function emit(event: PoolStreamEvent): void {
    for (const listener of listeners) {
      listener(event);
    }
  }

  function emitError(
    watch: PoolWatch,
    reason: ErrorReason,
    message: string,
    slot: number | null,
  ): void {
    if (watch.phase === 'closed' || watch.phase === 'migrated' || watch.phase === 'error') return;
    watch.phase = 'error';
    const event: ErrorEvent = {
      type: 'error',
      version: 1,
      pool: watch.pool,
      venue: watch.venue ?? null,
      slot,
      tsMs: options.clock.now(),
      reason,
      message: redactText(message),
    };
    emit(event);
    releasePool(watch);
  }

  function emitClosed(watch: PoolWatch, reason: string, slot: number | null): void {
    const event: ClosedEvent = {
      type: 'closed',
      version: 1,
      pool: watch.pool,
      venue: watch.venue ?? null,
      slot,
      tsMs: options.clock.now(),
      reason,
    };
    emit(event);
  }

  function emitGap(watch: PoolWatch, fromSlot: number, toSlot: number): void {
    if (!watch.venue) return;
    const event: GapEvent = {
      type: 'gap',
      version: 1,
      pool: watch.pool,
      venue: watch.venue,
      slot: toSlot,
      tsMs: options.clock.now(),
      fromSlot: BigInt(fromSlot),
      toSlot: BigInt(toSlot),
    };
    emit(event);
  }

  function emitMigrated(watch: PoolWatch, decode: PoolDecode, slot: number): void {
    if (watch.phase === 'closed' || watch.phase === 'migrated' || watch.phase === 'error') return;
    watch.phase = 'migrated';
    const venue = watch.venue ?? decode.state.venue;
    const event: MigratedEvent = {
      type: 'migrated',
      version: 1,
      pool: watch.pool,
      venue: migrationDestination(venue),
      slot,
      tsMs: options.clock.now(),
      fromPool: watch.pool,
      toPool: null,
    };
    emit(event);
    releasePool(watch);
  }

  function emitSnapshot(watch: PoolWatch, decode: PoolDecode, slot: number): void {
    const event: PoolSnapshotEvent = {
      type: 'snapshot',
      version: 1,
      pool: watch.pool,
      venue: decode.state.venue,
      slot,
      tsMs: options.clock.now(),
      decode,
    };
    emit(event);
  }

  function clearSettleTimer(watch: PoolWatch): void {
    if (watch.settleTimer === undefined) return;
    options.clock.clearTimeout(watch.settleTimer);
    watch.settleTimer = undefined;
  }

  function releasePool(watch: PoolWatch): void {
    clearSettleTimer(watch);
    for (const stop of watch.unwatch) {
      stop();
    }
    watch.unwatch.length = 0;
    watch.watched.clear();
  }

  function requiredSlots(watch: PoolWatch): bigint[] {
    return watch.required.map((account) => watch.accounts.get(account)?.slot ?? 0n);
  }

  function slotsConsistent(watch: PoolWatch): boolean {
    const slots = requiredSlots(watch);
    if (slots.length === 0) return false;
    const first = slots[0];
    return slots.every((slot) => slot === first);
  }

  function contextSlot(watch: PoolWatch): number {
    const slots = requiredSlots(watch);
    const max = slots.reduce((current, slot) => (slot > current ? slot : current), 0n);
    return Number(max);
  }

  function accountReader(watch: PoolWatch): DecodeContext['accounts'] {
    return {
      async getAccountInfo(account) {
        const cached = watch.accounts.get(account);
        if (cached) return cached.info;
        return options.rpc.getAccountInfo(account);
      },
    };
  }

  async function decodeWatch(watch: PoolWatch): Promise<PoolDecode | undefined> {
    const poolAccount = watch.accounts.get(watch.pool)?.info;
    if (!poolAccount) {
      emitClosed(watch, 'pool account is missing', contextSlot(watch) || null);
      emitError(watch, 'accountClosed', 'pool account is missing', contextSlot(watch) || null);
      return undefined;
    }
    if (poolAccount.lamports === 0n) {
      emitClosed(watch, 'pool account is closed', Number(poolAccount.slot));
      emitError(watch, 'accountClosed', 'pool account is closed', Number(poolAccount.slot));
      return undefined;
    }
    const orientation =
      options.config.baseMint || options.config.quoteMint
        ? {
            ...(options.config.baseMint ? { baseMint: options.config.baseMint } : {}),
            ...(options.config.quoteMint ? { quoteMint: options.config.quoteMint } : {}),
          }
        : undefined;
    const context: DecodeContext = {
      accounts: accountReader(watch),
      mints: mintCache,
      ...(orientation ? { orientation } : {}),
    };
    const decoded = await options.registry.decode(
      {
        pool: watch.pool,
        owner: poolAccount.owner,
        data: poolAccount.data,
        slot: poolAccount.slot,
      },
      context,
    );
    if (!decoded.ok) {
      if (decoded.error.code === 'unknownDecimals') {
        emitError(watch, 'decimalsUnavailable', decoded.error.message, Number(poolAccount.slot));
        return undefined;
      }
      if (decoded.error.code === 'unknownOwner') {
        emitError(watch, 'unsupportedVenue', decoded.error.message, Number(poolAccount.slot));
        return undefined;
      }
      if (decoded.error.code === 'missingAccount') {
        emitClosed(watch, decoded.error.message, Number(poolAccount.slot));
        emitError(watch, 'accountClosed', decoded.error.message, Number(poolAccount.slot));
        return undefined;
      }
      emitError(watch, 'decodeFailed', decoded.error.message, Number(poolAccount.slot));
      return undefined;
    }
    watch.venue = decoded.value.state.venue;
    return decoded.value;
  }

  function applyNotification(
    watch: PoolWatch,
    account: Address,
    notification: AccountNotification,
  ): boolean {
    const current = watch.accounts.get(account);
    if (current && notification.slot <= current.slot) {
      return false;
    }
    watch.accounts.set(account, { slot: notification.slot, info: notification.account });
    return true;
  }

  function scheduleSettle(watch: PoolWatch): void {
    if (watch.settleTimer !== undefined) return;
    const settleMs = options.config.settleMs;
    if (settleMs <= 0) {
      void syncPool(watch);
      return;
    }
    watch.settleTimer = options.clock.setTimeout(() => {
      watch.settleTimer = undefined;
      if (
        closed ||
        watch.syncing ||
        watch.phase === 'closed' ||
        watch.phase === 'migrated' ||
        watch.phase === 'error'
      ) {
        return;
      }
      if (slotsConsistent(watch)) {
        void publishIfConsistent(watch);
        return;
      }
      void syncPool(watch);
    }, settleMs);
  }

  async function publishIfConsistent(watch: PoolWatch): Promise<void> {
    if (watch.phase !== 'live' && watch.phase !== 'syncing') return;
    if (!slotsConsistent(watch)) {
      scheduleSettle(watch);
      return;
    }
    clearSettleTimer(watch);
    for (const account of watch.required) {
      const cached = watch.accounts.get(account);
      if (!cached?.info || cached.info.lamports === 0n) {
        emitClosed(watch, `account ${account} is closed`, contextSlot(watch) || null);
        emitError(
          watch,
          'accountClosed',
          `account ${account} is closed`,
          contextSlot(watch) || null,
        );
        return;
      }
    }
    const decoded = await decodeWatch(watch);
    if (!decoded) return;
    const slot = contextSlot(watch);
    if (decoded.complete) {
      emitMigrated(watch, decoded, slot);
      return;
    }
    watch.phase = 'live';
    if (watch.pendingGap && watch.lastPublishedSlot !== undefined) {
      emitGap(watch, watch.lastPublishedSlot, slot);
    }
    watch.pendingGap = false;
    watch.lastPublishedSlot = slot;
    emitSnapshot(watch, decoded, slot);
  }

  function ensureAccountWatch(watch: PoolWatch, account: Address): void {
    if (watch.watched.has(account)) return;
    watch.watched.add(account);
    const stop = options.hub.watchAccount(account, (notification) => {
      onAccountNotification(watch, account, notification);
    });
    watch.unwatch.push(stop);
  }

  async function syncPool(watch: PoolWatch): Promise<void> {
    if (
      closed ||
      watch.syncing ||
      watch.phase === 'closed' ||
      watch.phase === 'migrated' ||
      watch.phase === 'error'
    ) {
      return;
    }
    watch.syncing = true;
    watch.phase = 'syncing';
    watch.buffer = [];
    clearSettleTimer(watch);
    if (watch.lastPublishedSlot !== undefined) {
      watch.pendingGap = true;
    }
    try {
      ensureAccountWatch(watch, watch.pool);
      await options.hub.whenReady();
      const discovered = await options.rpc.getAccountInfo(watch.pool);
      if (!discovered) {
        emitClosed(watch, 'pool account is missing', null);
        emitError(watch, 'accountClosed', 'pool account is missing', null);
        return;
      }
      let related;
      try {
        related = relatedPoolAccounts(discovered.owner, discovered.data);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'pool account could not be decoded';
        const reason = message.startsWith('No venue adapter') ? 'unsupportedVenue' : 'decodeFailed';
        emitError(watch, reason, message, Number(discovered.slot));
        return;
      }
      watch.venue = related.venue;
      const required = [watch.pool, ...related.accounts];
      watch.required = required;
      for (const account of required) {
        ensureAccountWatch(watch, account);
      }
      await options.hub.whenReady();
      const snapshot = await options.rpc.getMultipleAccounts(required);
      watch.accounts.clear();
      required.forEach((account, index) => {
        watch.accounts.set(account, {
          slot: snapshot.slot,
          info: snapshot.accounts[index] ?? null,
        });
      });
      const buffered = watch.buffer;
      watch.buffer = [];
      for (const item of buffered) {
        if (item.notification.slot > snapshot.slot) {
          applyNotification(watch, item.account, item.notification);
        }
      }
      await publishIfConsistent(watch);
    } catch (error) {
      if (error instanceof VenueError && error.code === 'unknownDecimals') {
        emitError(watch, 'decimalsUnavailable', error.message, contextSlot(watch) || null);
        return;
      }
      emitError(
        watch,
        'decodeFailed',
        error instanceof Error ? error.message : 'pool sync failed',
        contextSlot(watch) || null,
      );
    } finally {
      watch.syncing = false;
    }
  }

  function onAccountNotification(
    watch: PoolWatch,
    account: Address,
    notification: AccountNotification,
  ): void {
    if (
      closed ||
      watch.phase === 'closed' ||
      watch.phase === 'migrated' ||
      watch.phase === 'error'
    ) {
      return;
    }
    if (watch.phase === 'syncing' || watch.syncing) {
      watch.buffer.push({ account, notification });
      return;
    }
    if (!applyNotification(watch, account, notification)) {
      return;
    }
    void publishIfConsistent(watch);
  }

  return {
    async watch(poolList) {
      for (const pool of poolList) {
        if (pools.has(pool)) continue;
        const watch: PoolWatch = {
          pool,
          phase: 'syncing',
          venue: undefined,
          required: [pool],
          accounts: new Map(),
          buffer: [],
          unwatch: [],
          watched: new Set(),
          syncing: false,
          lastPublishedSlot: undefined,
          pendingGap: false,
          settleTimer: undefined,
        };
        pools.set(pool, watch);
        try {
          await syncPool(watch);
        } catch (error) {
          emitError(
            watch,
            'decodeFailed',
            error instanceof Error ? error.message : 'pool watch failed',
            null,
          );
        }
      }
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      if (closed) return;
      closed = true;
      stopSwitch();
      stopResync();
      for (const watch of pools.values()) {
        releasePool(watch);
      }
      pools.clear();
      listeners.clear();
    },
  };
}
