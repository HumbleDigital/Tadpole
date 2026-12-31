// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { createReadOnlyRpc } from './rpc/client.js';
import { createFakeClock, createFakeNetwork, testConfig } from './streamTestkit.js';
import { createSubscriptionHub, SubscriptionLimitError } from './subscriptions.js';
import { BASE_VAULT, POOL, QUOTE_VAULT } from './venues/testkit.js';

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 40; i += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  for (let i = 0; i < 40; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('timed out waiting for condition');
}

function setup(limit = 32) {
  const clock = createFakeClock();
  const network = createFakeNetwork();
  const config = testConfig({ subscriptionLimit: limit });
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
    pingIntervalMs: 50,
    pingTimeoutMs: 20,
    slotSilenceMs: 80,
  });
  return { clock, network, rpc, hub, config };
}

describe('createSubscriptionHub', () => {
  it('shares one account subscription across watchers and uses one socket', async () => {
    const { hub, network, rpc } = setup();
    const seen: number[] = [];
    const stopA = hub.watchAccount(POOL, () => {
      seen.push(1);
    });
    const stopB = hub.watchAccount(POOL, () => {
      seen.push(2);
    });
    await hub.whenReady();
    expect(hub.activeAccountCount()).toBe(1);
    expect(network.subscriptionConnects).toHaveLength(1);
    expect(network.accountSubscribeCalls.filter((call) => call.account === POOL)).toHaveLength(1);
    stopA();
    expect(hub.activeAccountCount()).toBe(1);
    stopB();
    expect(hub.activeAccountCount()).toBe(0);
    hub.close();
    rpc.close();
  });

  it('enforces the subscription limit with a typed error', async () => {
    const { hub, rpc } = setup(2);
    hub.watchAccount(POOL, () => undefined);
    await hub.whenReady();
    expect(() => hub.watchAccount(BASE_VAULT, () => undefined)).toThrow(SubscriptionLimitError);
    expect(hub.activeAccountCount()).toBe(1);
    hub.close();
    rpc.close();
  });

  it('releases the account subscription when the last watcher leaves', async () => {
    const { hub, network, rpc } = setup();
    const stop = hub.watchAccount(POOL, () => undefined);
    await hub.whenReady();
    const channel = network.channels[0];
    expect(channel?.subscriptions.size).toBeGreaterThan(0);
    stop();
    await waitFor(() => (channel?.subscriptions.size ?? 0) === 0 || network.channels.length === 0);
    expect(hub.activeAccountCount()).toBe(0);
    hub.close();
    rpc.close();
  });

  it('restores every subscription after a disconnect', async () => {
    const { hub, network, rpc, clock } = setup();
    hub.watchAccount(POOL, () => undefined);
    hub.watchAccount(BASE_VAULT, () => undefined);
    await hub.whenReady();
    const firstConnects = network.subscriptionConnects.length;
    const firstSubs = network.accountSubscribeCalls.length;
    let resyncs = 0;
    hub.onResync(() => {
      resyncs += 1;
    });
    network.closeSockets();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await clock.advance(10);
    await hub.whenReady();
    await waitFor(() => network.accountSubscribeCalls.length >= firstSubs + 2);
    expect(network.subscriptionConnects.length).toBeGreaterThan(firstConnects);
    expect(
      network.accountSubscribeCalls
        .map((call) => call.account)
        .slice(-2)
        .sort(),
    ).toEqual([BASE_VAULT, POOL].sort());
    expect(resyncs).toBeGreaterThan(0);
    hub.close();
    rpc.close();
  });

  it('reconnects once when pings time out or slots go silent', async () => {
    const { hub, network, rpc, clock } = setup();
    hub.watchAccount(POOL, () => undefined);
    hub.watchAccount(QUOTE_VAULT, () => undefined);
    await hub.whenReady();
    const connects = network.subscriptionConnects.length;
    network.stallPings = true;
    await clock.advance(50);
    await clock.advance(20);
    await clock.advance(10);
    await hub.whenReady();
    expect(network.subscriptionConnects.length).toBe(connects + 1);

    const afterPing = network.subscriptionConnects.length;
    network.stallPings = false;
    await clock.advance(80);
    await clock.advance(10);
    await hub.whenReady();
    expect(network.subscriptionConnects.length).toBe(afterPing + 1);
    hub.close();
    rpc.close();
  });

  it('clears timers on close', async () => {
    const { hub, rpc, clock } = setup();
    hub.watchAccount(POOL, () => undefined);
    await hub.whenReady();
    expect(hub.pendingTimerCount()).toBeGreaterThan(0);
    hub.close();
    rpc.close();
    expect(hub.pendingTimerCount()).toBe(0);
    expect(clock.pendingTimerCount()).toBe(0);
  });
});
