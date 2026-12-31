// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { cliUsage, parseCli } from './cliParse.js';

describe('parseCli', () => {
  it('parses the contract commands and watch flags', () => {
    expect(parseCli(['demo'])).toMatchObject({ ok: true, kind: 'command', name: 'demo' });
    expect(parseCli(['snapshot', 'So11111111111111111111111111111111111111112'])).toMatchObject({
      ok: true,
      name: 'snapshot',
      positionals: ['So11111111111111111111111111111111111111112'],
    });
    expect(
      parseCli([
        'watch',
        'So11111111111111111111111111111111111111112',
        '--json',
        '--record',
        'out.ndjson',
      ]),
    ).toMatchObject({
      ok: true,
      name: 'watch',
      record: 'out.ndjson',
    });
    expect(parseCli(['watch', '--replay', 'fixtures/demo.ndjson'])).toMatchObject({
      ok: true,
      name: 'watch',
      replay: 'fixtures/demo.ndjson',
    });
    expect(
      parseCli(['decode', '--data', 'abc', '--owner', 'owner', '--pool', 'pool']),
    ).toMatchObject({
      ok: true,
      name: 'decode',
      data: 'abc',
      owner: 'owner',
      poolLabel: 'pool',
    });
    expect(parseCli(['discover', 'So11111111111111111111111111111111111111112'])).toMatchObject({
      ok: true,
      name: 'discover',
    });
  });

  it('rejects missing commands, unknown commands, and incomplete flags', () => {
    expect(parseCli([])).toMatchObject({ ok: false });
    expect(parseCli(['nope'])).toMatchObject({ ok: false, message: 'Unknown command: nope' });
    expect(parseCli(['snapshot'])).toMatchObject({ ok: false });
    expect(parseCli(['watch', '--replay'])).toMatchObject({ ok: false });
    expect(parseCli(['watch', '--replay', 'a', '--record', 'b'])).toMatchObject({ ok: false });
    expect(parseCli(['decode', '--data', 'abc'])).toMatchObject({ ok: false });
  });

  it('returns subcommand help instead of the top-level usage', () => {
    expect(parseCli(['--help'])).toEqual({ ok: true, kind: 'help', command: undefined });
    expect(parseCli(['watch', '--help'])).toEqual({ ok: true, kind: 'help', command: 'watch' });
    expect(parseCli(['decode', '-h'])).toEqual({ ok: true, kind: 'help', command: 'decode' });
    expect(cliUsage('watch')).toContain('Usage: tadpole watch <pool...>');
    expect(cliUsage('watch')).toContain('--replay <file>');
    expect(cliUsage('watch')).not.toContain('Commands:');
    expect(cliUsage('decode')).toContain('--data <base64>');
    expect(cliUsage()).toContain('Usage: tadpole <command> [options]');
  });
});
