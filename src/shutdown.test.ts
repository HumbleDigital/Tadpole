// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { createPoolStream } from './poolStream.js';
import { createReadOnlyRpc } from './rpc/client.js';
import { installShutdownSignals } from './shutdown.js';
import { createFakeClock, createFakeNetwork, testConfig } from './streamTestkit.js';
import { createSubscriptionHub } from './subscriptions.js';
import { encodeRaydiumCpmmAccount, RAYDIUM_CPMM_PROGRAM_ID } from './venues/raydiumCpmm.js';
import { createVenueRegistry } from './venues/registry.js';
import { TOKEN_PROGRAM_ID } from './venues/spl.js';
import {
  BASE_MINT,
  BASE_VAULT,
  mintEntry,
  POOL,
  QUOTE_MINT,
  QUOTE_VAULT,
  vaultEntry,
} from './venues/testkit.js';

class FakeProcess extends EventEmitter {
  override on(event: 'SIGINT' | 'SIGTERM', listener: () => void): this {
    return super.on(event, listener);
  }

  override off(event: 'SIGINT' | 'SIGTERM', listener: () => void): this {
    return super.off(event, listener);
  }
}

async function started() {
  const clock = createFakeClock();
  const network = createFakeNetwork();
  network.setAccount(POOL, {
    owner: RAYDIUM_CPMM_PROGRAM_ID,
    data: encodeRaydiumCpmmAccount({
      token0Vault: BASE_VAULT,
      token1Vault: QUOTE_VAULT,
      token0Mint: BASE_MINT,
      token1Mint: QUOTE_MINT,
    }),
  });
  network.setAccount(BASE_VAULT, {
    owner: TOKEN_PROGRAM_ID,
    data: vaultEntry(BASE_VAULT, BASE_MINT, 2_000_000n).data,
  });
  network.setAccount(QUOTE_VAULT, {
    owner: TOKEN_PROGRAM_ID,
    data: vaultEntry(QUOTE_VAULT, QUOTE_MINT, 4_000_000_000n).data,
  });
  network.setAccount(BASE_MINT, { owner: TOKEN_PROGRAM_ID, data: mintEntry(BASE_MINT, 6).data });
  network.setAccount(QUOTE_MINT, { owner: TOKEN_PROGRAM_ID, data: mintEntry(QUOTE_MINT, 9).data });
  const config = testConfig();
  const rpc = createReadOnlyRpc(config, {
    clock,
    createHttpTransport: (url) => network.createHttpTransport(url),
    createSubscriptionTransport: (url) => network.createSubscriptionTransport(url),
  });
  const hub = createSubscriptionHub({
    rpc,
    clock,
    reconnect: config.reconnect,
    subscriptionLimit: config.subscriptionLimit,
  });
  const stream = createPoolStream({
    rpc,
    hub,
    registry: createVenueRegistry(),
    config,
    clock,
  });
  await stream.watch([POOL]);
  return { clock, hub, stream, rpc };
}

describe('installShutdownSignals', () => {
  it('closes subscriptions and timers on SIGINT', async () => {
    const ctx = await started();
    const proc = new FakeProcess();
    installShutdownSignals(() => {
      ctx.stream.close();
      ctx.hub.close();
      ctx.rpc.close();
    }, proc);
    proc.emit('SIGINT');
    expect(ctx.hub.activeAccountCount()).toBe(0);
    expect(ctx.hub.pendingTimerCount()).toBe(0);
    expect(ctx.clock.pendingTimerCount()).toBe(0);
  });

  it('closes subscriptions and timers on SIGTERM', async () => {
    const ctx = await started();
    const proc = new FakeProcess();
    installShutdownSignals(() => {
      ctx.stream.close();
      ctx.hub.close();
      ctx.rpc.close();
    }, proc);
    proc.emit('SIGTERM');
    expect(ctx.hub.activeAccountCount()).toBe(0);
    expect(ctx.hub.pendingTimerCount()).toBe(0);
    expect(ctx.clock.pendingTimerCount()).toBe(0);
  });
});
