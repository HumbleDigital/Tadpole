// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { parseRecordText, RecordError } from './record.js';
import { createReplayTransport } from './replay.js';
import { createVirtualClock } from './virtualClock.js';
import { POOL } from './venues/testkit.js';

function recordWithSnapshots(): string {
  return `${JSON.stringify({
    format: 'tadpole-record',
    version: 1,
    created: '2023-11-14T22:13:20.000Z',
    tadpoleVersion: '1.2.0',
  })}
${JSON.stringify({
  type: 'snapshot',
  tsMs: 1_000,
  slot: 10,
  method: 'getAccountInfo',
  accounts: [POOL],
  values: [null],
})}
`;
}

describe('createReplayTransport', () => {
  it('rejects a snapshot whose method or accounts do not match the request', async () => {
    const replay = createReplayTransport(
      parseRecordText(recordWithSnapshots()),
      createVirtualClock(),
    );
    const http = replay.createHttpTransport('https://replay.example');
    await expect(
      http({
        payload: { id: '1', method: 'getMultipleAccounts', params: [[POOL]] },
      } as never),
    ).rejects.toBeInstanceOf(RecordError);
    replay.close();
  });

  it('answers getSlot from the current replay slot', async () => {
    const replay = createReplayTransport(
      parseRecordText(recordWithSnapshots()),
      createVirtualClock(),
    );
    const http = replay.createHttpTransport('https://replay.example');
    const response = (await http({
      payload: { id: '1', method: 'getSlot', params: [] },
    } as never)) as { result: number };
    expect(response.result).toBe(0);
    replay.close();
  });
});
