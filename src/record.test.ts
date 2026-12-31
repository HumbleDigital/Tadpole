// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadTadpoleConfig } from './config.js';
import { createRecorder, parseRecordText, recordRpc, RecordError } from './record.js';
import { createReadOnlyRpc } from './rpc/client.js';
import { createFakeClock, createFakeNetwork, testConfig } from './streamTestkit.js';
import { encodeRaydiumCpmmAccount, RAYDIUM_CPMM_PROGRAM_ID } from './venues/raydiumCpmm.js';
import {
  BASE_MINT,
  BASE_VAULT,
  mintEntry,
  POOL,
  QUOTE_MINT,
  QUOTE_VAULT,
  vaultEntry,
} from './venues/testkit.js';
import { TOKEN_PROGRAM_ID } from './venues/spl.js';
import { createSubscriptionHub } from './subscriptions.js';
import { createPoolStream } from './poolStream.js';
import { createVenueRegistry } from './venues/registry.js';

const SECRET_URL = 'https://alice:s3cret-token@rpc.example/v1?api_key=super-secret-key';

function headerLine(): string {
  return JSON.stringify({
    format: 'tadpole-record',
    version: 1,
    created: '2023-11-14T22:13:20.000Z',
    tadpoleVersion: '1.2.0',
  });
}

describe('record format', () => {
  it('parses a valid header and account update', () => {
    const text = `${headerLine()}
${JSON.stringify({
  type: 'accountUpdate',
  tsMs: 1_000,
  pool: POOL,
  account: POOL,
  owner: RAYDIUM_CPMM_PROGRAM_ID,
  slot: 10,
  lamports: '1',
  executable: false,
  data: 'AQID',
})}
`;
    const parsed = parseRecordText(text);
    expect(parsed.header.format).toBe('tadpole-record');
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0]?.type).toBe('accountUpdate');
  });

  it('rejects a bad header, version, truncated line, and empty file', () => {
    expect(() => parseRecordText('')).toThrow(RecordError);
    expect(() =>
      parseRecordText('{"format":"nope","version":1,"created":"x","tadpoleVersion":"1"}'),
    ).toThrow(/format/);
    expect(() =>
      parseRecordText(
        JSON.stringify({
          format: 'tadpole-record',
          version: 2,
          created: '2023-11-14T22:13:20.000Z',
          tadpoleVersion: '1.2.0',
        }),
      ),
    ).toThrow(/version/);
    expect(() => parseRecordText(`${headerLine()}\n{"type":"accountUpdate"`)).toThrow(
      /truncated or corrupt/,
    );
    expect(() =>
      parseRecordText(`${headerLine()}\n\n${JSON.stringify({ type: 'slot', tsMs: 1, slot: 1 })}`),
    ).toThrow(/empty/);
    expect(() =>
      parseRecordText(
        `${headerLine()}\n${JSON.stringify({ type: 'snapshot', tsMs: 1, slot: 1, method: 'getSlot', accounts: [], values: [] })}`,
      ),
    ).toThrow(/snapshot method/);
    expect(() =>
      parseRecordText(`${headerLine()}\n${JSON.stringify({ type: 'mystery', tsMs: 1 })}`),
    ).toThrow(/unknown type/);
    const extras = parseRecordText(
      `${headerLine()}
${JSON.stringify({ type: 'slot', tsMs: 2, slot: 11 })}
${JSON.stringify({ type: 'disconnect', tsMs: 3, reason: 'channel closed' })}
${JSON.stringify({ type: 'reconnect', tsMs: 4 })}
${JSON.stringify({ type: 'providerSwitch', tsMs: 5, from: 'primary', to: 'fallback', reason: 'timeout' })}
${JSON.stringify({ type: 'closed', version: 1, pool: POOL, venue: 'raydium-cpmm', slot: 12, tsMs: 6, reason: 'closed' })}
${JSON.stringify({ type: 'migrated', version: 1, pool: POOL, venue: 'pump-amm', slot: 13, tsMs: 7, fromPool: POOL, toPool: null })}
`,
    );
    expect(extras.events.map((event) => event.type)).toEqual([
      'slot',
      'disconnect',
      'reconnect',
      'providerSwitch',
      'closed',
      'migrated',
    ]);
    try {
      parseRecordText(`${headerLine()}\n{"type":"accountUpdate"`);
    } catch (error) {
      expect(error).toBeInstanceOf(RecordError);
      expect((error as RecordError).exitCode).toBe(4);
    }
  });

  it('never writes credential-bearing config URLs into a recording', async () => {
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
    network.setAccount(QUOTE_MINT, {
      owner: TOKEN_PROGRAM_ID,
      data: mintEntry(QUOTE_MINT, 9).data,
    });

    const config = loadTadpoleConfig({
      argv: [],
      env: { TADPOLE_RPC_URL: SECRET_URL },
      cwd: '/tmp',
      readFile: () => {
        throw new Error('missing');
      },
    });
    const dir = mkdtempSync(join(tmpdir(), 'tadpole-record-'));
    const path = join(dir, 'session.ndjson');
    const recorder = createRecorder({ clock, tadpoleVersion: '1.2.0', path });
    const live = createReadOnlyRpc(config, {
      clock,
      createHttpTransport: (url) => network.createHttpTransport(url),
      createSubscriptionTransport: (url) => network.createSubscriptionTransport(url),
    });
    const rpc = recordRpc(live, recorder, clock, [POOL]);
    const hub = createSubscriptionHub({
      rpc,
      clock,
      reconnect: testConfig({ fallback: false }).reconnect,
      subscriptionLimit: 32,
    });
    const stream = createPoolStream({
      rpc,
      hub,
      registry: createVenueRegistry(),
      config,
      clock,
    });
    await stream.watch([POOL]);
    recorder.writeDisconnect(`failed ${SECRET_URL}`);
    recorder.close();
    stream.close();
    hub.close();
    rpc.close();
    const written = readFileSync(path, 'utf8');
    expect(written).not.toContain('s3cret-token');
    expect(written).not.toContain('super-secret-key');
    expect(written).not.toContain('alice');
    expect(written).not.toContain(SECRET_URL);
    expect(written).toContain('tadpole-record');
  });
});
