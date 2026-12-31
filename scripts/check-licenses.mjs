// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function parseSemver(version) {
  const match = String(version || '0.0.0').trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    throw new Error(`Unsupported version string: ${version}`);
  }
  return match.slice(1).map((part) => Number(part));
}

function versionGte(left, right) {
  const a = parseSemver(left);
  const b = parseSemver(right);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return true;
}

function normalizeLicenseValue(value) {
  if (value == null) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((entry) => {
        if (typeof entry === 'string') return entry.trim();
        if (entry && typeof entry === 'object' && typeof entry.type === 'string') {
          return entry.type.trim();
        }
        return '';
      })
      .filter(Boolean);
    if (parts.length === 0) return null;
    if (parts.length === 1) return parts[0];
    return `(${parts.join(' OR ')})`;
  }
  if (typeof value === 'object' && typeof value.type === 'string') {
    return value.type.trim() || null;
  }
  return null;
}

function tokenizeSpdx(expression) {
  const tokens = [];
  const re = /\s*(\(|\)|AND|OR|WITH|[A-Za-z0-9.+-]+)\s*/gy;
  let index = 0;
  while (index < expression.length) {
    re.lastIndex = index;
    const match = re.exec(expression);
    if (!match) {
      throw new Error(`Unrecognized SPDX token near: ${expression.slice(index)}`);
    }
    tokens.push(match[1]);
    index = re.lastIndex;
  }
  return tokens;
}

function parseSpdx(expression) {
  const tokens = tokenizeSpdx(expression);
  let i = 0;

  function peek() {
    return tokens[i];
  }
  function consume(expected) {
    const token = tokens[i];
    if (expected && token !== expected) {
      throw new Error(`Expected ${expected} in SPDX expression: ${expression}`);
    }
    i += 1;
    return token;
  }

  function parsePrimary() {
    if (peek() === '(') {
      consume('(');
      const node = parseOr();
      consume(')');
      return node;
    }
    const id = consume();
    if (!id || id === ')' || id === 'AND' || id === 'OR' || id === 'WITH') {
      throw new Error(`Invalid SPDX expression: ${expression}`);
    }
    if (peek() === 'WITH') {
      consume('WITH');
      const exception = consume();
      return { type: 'license', id: `${id} WITH ${exception}` };
    }
    return { type: 'license', id };
  }

  function parseAnd() {
    let node = parsePrimary();
    while (peek() === 'AND') {
      consume('AND');
      node = { type: 'and', left: node, right: parsePrimary() };
    }
    return node;
  }

  function parseOr() {
    let node = parseAnd();
    while (peek() === 'OR') {
      consume('OR');
      node = { type: 'or', left: node, right: parseAnd() };
    }
    return node;
  }

  const ast = parseOr();
  if (i !== tokens.length) {
    throw new Error(`Invalid SPDX expression: ${expression}`);
  }
  return ast;
}

function evaluateSpdx(node, allowlist) {
  if (node.type === 'license') {
    return allowlist.has(node.id);
  }
  if (node.type === 'and') {
    return evaluateSpdx(node.left, allowlist) && evaluateSpdx(node.right, allowlist);
  }
  if (node.type === 'or') {
    return evaluateSpdx(node.left, allowlist) || evaluateSpdx(node.right, allowlist);
  }
  return false;
}

function licenseAllowed(expression, allowlist) {
  if (!expression) return false;
  const unknown = new Set(['UNLICENSED', 'UNKNOWN', 'NONE', 'NOASSERTION']);
  if (unknown.has(expression.toUpperCase())) return false;
  try {
    return evaluateSpdx(parseSpdx(expression), allowlist);
  } catch {
    return allowlist.has(expression);
  }
}

function collectLockfilePackages(lockfile) {
  const packages = [];
  for (const [pkgPath, meta] of Object.entries(lockfile.packages || {})) {
    if (!pkgPath) continue;
    packages.push({
      path: pkgPath,
      name: meta.name || pkgPath.split('node_modules/').pop(),
      version: meta.version || null,
      optional: Boolean(meta.optional),
    });
  }
  return packages;
}

function loadInstalledPackage(rootDir, pkgPath) {
  const packageJsonPath = path.join(rootDir, pkgPath, 'package.json');
  if (!fs.existsSync(packageJsonPath)) {
    return { missing: true, packageJsonPath };
  }
  const pkg = readJson(packageJsonPath);
  const license = normalizeLicenseValue(pkg.license ?? pkg.licenses);
  return {
    missing: false,
    packageJsonPath,
    name: pkg.name,
    version: pkg.version,
    license,
  };
}

function findException(exceptions, name) {
  return exceptions.find((entry) => entry.name === name) || null;
}

export function checkLicenses({
  rootDir = ROOT,
  configPath = path.join(ROOT, 'license-check.config.json'),
  packageJsonPath = path.join(rootDir, 'package.json'),
  lockfilePath = path.join(rootDir, 'package-lock.json'),
} = {}) {
  const errors = [];
  const warnings = [];
  const config = readJson(configPath);
  const allowlist = new Set(config.allowlist || []);
  const exceptions = Array.isArray(config.exceptions) ? config.exceptions : [];
  const rootPackage = readJson(packageJsonPath);
  const lockfile = readJson(lockfilePath);
  const packages = collectLockfilePackages(lockfile);
  const seenExceptionNames = new Set();

  for (const exception of exceptions) {
    if (!exception.name || !exception.reason || !exception.expiresWhenPackageVersionGte) {
      errors.push(`Exception for ${exception.name || '<unnamed>'} is missing name, reason, or expiresWhenPackageVersionGte`);
      continue;
    }
    if (versionGte(rootPackage.version, exception.expiresWhenPackageVersionGte)) {
      errors.push(
        `Exception for ${exception.name} expired: package.json version ${rootPackage.version} is >= ${exception.expiresWhenPackageVersionGte}`,
      );
    }
  }

  for (const entry of packages) {
    const installed = loadInstalledPackage(rootDir, entry.path);
    const name = installed.name || entry.name;
    const version = installed.version || entry.version;
    if (installed.missing) {
      if (entry.optional) {
        warnings.push(`Skipped optional lockfile package not installed on this platform: ${entry.path}`);
        continue;
      }
      errors.push(`Missing installed package.json for lockfile entry ${entry.path}`);
      continue;
    }

    const exception = findException(exceptions, name);
    if (exception) seenExceptionNames.add(name);

    if (!installed.license) {
      if (exception) {
        warnings.push(`${name}@${version}: missing license covered by temporary exception`);
        continue;
      }
      errors.push(`${name}@${version}: missing license (${installed.packageJsonPath})`);
      continue;
    }

    if (licenseAllowed(installed.license, allowlist)) {
      continue;
    }

    if (exception) {
      if (exception.license && exception.license !== installed.license) {
        errors.push(
          `${name}@${version}: exception license ${exception.license} does not match installed license ${installed.license}`,
        );
      } else {
        warnings.push(`${name}@${version}: ${installed.license} covered by temporary exception`);
      }
      continue;
    }

    errors.push(`${name}@${version}: license ${installed.license} is not allowlisted`);
  }

  for (const exception of exceptions) {
    if (exception.name && !seenExceptionNames.has(exception.name)) {
      warnings.push(`Exception for ${exception.name} did not match any installed package`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    packageCount: packages.length,
  };
}

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;
  return process.argv[index + 1] || null;
}

function main() {
  const rootDir = path.resolve(argValue('--root') || ROOT);
  const result = checkLicenses({
    rootDir,
    configPath: path.resolve(argValue('--config') || path.join(rootDir, 'license-check.config.json')),
    packageJsonPath: path.join(rootDir, 'package.json'),
    lockfilePath: path.join(rootDir, 'package-lock.json'),
  });
  for (const warning of result.warnings) {
    console.warn(`warn: ${warning}`);
  }
  if (!result.ok) {
    for (const error of result.errors) {
      console.error(`error: ${error}`);
    }
    console.error(`License check failed for ${result.errors.length} finding(s) across ${result.packageCount} packages.`);
    process.exit(1);
  }
  console.log(`License check passed for ${result.packageCount} packages.`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main();
}
