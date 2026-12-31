// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.join(__dirname, '..');
const checkerPath = path.join(repoRoot, 'scripts', 'check-licenses.mjs');

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function makeFixture(overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tadpole-license-'));
  writeJson(path.join(root, 'package.json'), {
    name: 'fixture',
    version: overrides.rootVersion || '1.2.0',
    license: 'Apache-2.0',
  });
  writeJson(path.join(root, 'package-lock.json'), {
    lockfileVersion: 3,
    packages: {
      '': { name: 'fixture', version: overrides.rootVersion || '1.2.0' },
      'node_modules/ok-pkg': { version: '1.0.0', license: 'MIT' },
      'node_modules/bad-pkg': { version: '1.0.0', license: overrides.badLicense || 'MIT' },
    },
  });
  writeJson(path.join(root, 'node_modules', 'ok-pkg', 'package.json'), {
    name: 'ok-pkg',
    version: '1.0.0',
    license: 'MIT',
  });
  writeJson(path.join(root, 'node_modules', 'bad-pkg', 'package.json'), {
    name: 'bad-pkg',
    version: '1.0.0',
    license: overrides.badLicense || 'MIT',
  });
  writeJson(path.join(root, 'license-check.config.json'), {
    allowlist: ['MIT', 'Apache-2.0'],
    exceptions: overrides.exceptions || [],
  });
  return root;
}

function runChecker(root) {
  return spawnSync(process.execPath, [checkerPath, '--root', root], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

describe('check-licenses', () => {
  test('repo license check passes on the installed tree', () => {
    const result = spawnSync(process.execPath, [checkerPath], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/License check passed/);
  });

  test('fails on a non-allowlisted license', () => {
    const root = makeFixture({ badLicense: 'GPL-3.0-only' });
    const result = runChecker(root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/bad-pkg@1.0.0: license GPL-3.0-only is not allowlisted/);
  });

  test('fails when package.json version is >= 2.0.0 and an exception remains', () => {
    const root = makeFixture({
      rootVersion: '2.0.0',
      exceptions: [
        {
          name: 'rpc-websockets',
          license: 'LGPL-3.0-only',
          reason: 'temporary',
          expiresWhenPackageVersionGte: '2.0.0',
        },
      ],
    });
    const result = runChecker(root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/Exception for rpc-websockets expired/);
  });
});
