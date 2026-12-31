// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

export const CLI_COMMANDS = ['demo', 'snapshot', 'watch', 'decode', 'inspect', 'discover'] as const;

export type CliCommandName = (typeof CLI_COMMANDS)[number];

export type CliParseError = {
  readonly ok: false;
  readonly message: string;
};

export type CliHelp = {
  readonly ok: true;
  readonly kind: 'help';
};

export type CliCommand = {
  readonly ok: true;
  readonly kind: 'command';
  readonly name: CliCommandName;
  readonly positionals: readonly string[];
  readonly data: string | undefined;
  readonly owner: string | undefined;
  readonly replay: string | undefined;
  readonly record: string | undefined;
  readonly account: string | undefined;
  readonly poolLabel: string | undefined;
};

export type CliParseResult = CliParseError | CliHelp | CliCommand;

const COMMANDS = new Set<string>(CLI_COMMANDS);

const VALUE_FLAGS = new Set([
  '--data',
  '--owner',
  '--replay',
  '--record',
  '--account',
  '--pool',
  '--pools',
  '--config',
  '--base-mint',
  '--quote-mint',
  '--commitment',
  '--candle-interval',
  '--candle-intervals',
  '--subscription-limit',
  '--reconnect-max-attempts',
  '--reconnect-initial-delay-ms',
  '--reconnect-max-delay-ms',
  '--reconnect-jitter-ratio',
  '--reconnect-failover-after',
  '--log-level',
  '--output-format',
  '--format',
]);

const BOOLEAN_FLAGS = new Set(['--json', '--help', '-h']);

function flagName(token: string): string {
  return token.includes('=') ? token.slice(0, token.indexOf('=')) : token;
}

function takeValue(
  argv: readonly string[],
  index: number,
): { value: string; nextIndex: number } | undefined {
  const token = argv[index];
  if (!token) return undefined;
  if (token.includes('=')) {
    const value = token.slice(token.indexOf('=') + 1);
    if (!value) return undefined;
    return { value, nextIndex: index };
  }
  const next = argv[index + 1];
  if (!next || next.startsWith('-')) return undefined;
  return { value: next, nextIndex: index + 1 };
}

export function cliUsage(): string {
  return [
    'Usage: tadpole <command> [options]',
    '',
    'Commands:',
    '  demo                         Replay the built-in demonstration fixture',
    '  snapshot <pool>              Print one pool snapshot',
    '  watch <pool...>              Stream pool ticks',
    '  decode [<pool>]              Decode a pool account',
    '  inspect [<account>]          Inspect a raw account',
    '  discover <mint>              List pools for a mint (optional, needs SOLANATRACKER_DATA_API_KEY)',
    '',
    'Watch flags: --json --format --replay <file> --record <file>',
    'Decode/inspect flags: --data <base64> --owner <program-id> --pool <address> --account <address>',
  ].join('\n');
}

export function parseCli(argv: readonly string[]): CliParseResult {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    if (argv.length === 0) {
      return { ok: false, message: cliUsage() };
    }
    return { ok: true, kind: 'help' };
  }

  const commandToken = argv[0];
  if (!commandToken || commandToken.startsWith('-')) {
    return { ok: false, message: `Missing command.\n${cliUsage()}` };
  }
  if (!COMMANDS.has(commandToken)) {
    return { ok: false, message: `Unknown command: ${commandToken}` };
  }
  const name = commandToken as CliCommandName;
  const positionals: string[] = [];
  let data: string | undefined;
  let owner: string | undefined;
  let replay: string | undefined;
  let record: string | undefined;
  let account: string | undefined;
  let poolLabel: string | undefined;

  for (let i = 1; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token) continue;
    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }
    const flag = flagName(token);
    if (BOOLEAN_FLAGS.has(flag)) {
      continue;
    }
    if (!VALUE_FLAGS.has(flag) && flag !== '--rpc-url' && flag !== '--rpc-fallback-url') {
      return { ok: false, message: `Unknown flag: ${flag}` };
    }
    if (flag === '--rpc-url' || flag === '--rpc-fallback-url') {
      continue;
    }
    const taken = takeValue(argv, i);
    if (!taken) {
      return { ok: false, message: `Missing value for ${flag}` };
    }
    i = taken.nextIndex;
    if (flag === '--data') data = taken.value;
    if (flag === '--owner') owner = taken.value;
    if (flag === '--replay') replay = taken.value;
    if (flag === '--record') record = taken.value;
    if (flag === '--account') account = taken.value;
    if (flag === '--pool') poolLabel = taken.value;
  }

  if (replay && record) {
    return { ok: false, message: 'Use either --replay or --record, not both' };
  }
  if ((replay || record) && name !== 'watch') {
    return { ok: false, message: `${name} does not accept --replay or --record` };
  }
  if ((data || owner) && name !== 'decode' && name !== 'inspect') {
    return { ok: false, message: `${name} does not accept --data or --owner` };
  }
  if (name === 'snapshot' && positionals.length !== 1) {
    return { ok: false, message: 'snapshot requires a pool address' };
  }
  if (name === 'watch' && positionals.length === 0 && !replay) {
    return { ok: false, message: 'watch requires at least one pool address' };
  }
  if (name === 'discover' && positionals.length !== 1) {
    return { ok: false, message: 'discover requires a mint address' };
  }
  if (name === 'decode' && positionals.length > 1) {
    return { ok: false, message: 'decode accepts at most one pool address' };
  }
  if (name === 'inspect' && positionals.length > 1) {
    return { ok: false, message: 'inspect accepts at most one account address' };
  }
  if (name === 'demo' && positionals.length > 0) {
    return { ok: false, message: 'demo does not accept positional arguments' };
  }
  if ((name === 'decode' || name === 'inspect') && Boolean(data) !== Boolean(owner)) {
    return { ok: false, message: `${name} requires --data and --owner together` };
  }
  if (name === 'decode' && positionals.length === 0 && !data && !poolLabel) {
    return { ok: false, message: 'decode requires a pool address or --data with --owner' };
  }
  if (name === 'inspect' && positionals.length === 0 && !data && !account) {
    return { ok: false, message: 'inspect requires an account address or --data with --owner' };
  }

  return {
    ok: true,
    kind: 'command',
    name,
    positionals,
    data,
    owner,
    replay,
    record,
    account,
    poolLabel,
  };
}
