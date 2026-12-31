// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

const REDACTED = 'REDACTED';

const SENSITIVE_QUERY_KEYS = new Set([
  'api_key',
  'apikey',
  'api-key',
  'key',
  'token',
  'access_token',
  'auth',
  'authorization',
  'secret',
  'password',
]);

function looksLikeSecretSegment(segment: string): boolean {
  if (segment.length < 16) {
    return false;
  }
  return /^[A-Za-z0-9._~+/=-]+$/.test(segment);
}

export function redactUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return raw.replace(/\/\/([^/@]+)@/g, `//${REDACTED}@`);
  }

  if (parsed.username || parsed.password) {
    parsed.username = REDACTED;
    parsed.password = parsed.password ? REDACTED : '';
  }

  for (const key of [...parsed.searchParams.keys()]) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase()) || parsed.searchParams.get(key)) {
      parsed.searchParams.set(key, REDACTED);
    }
  }

  const segments = parsed.pathname.split('/');
  parsed.pathname = segments
    .map((segment) => (looksLikeSecretSegment(segment) ? REDACTED : segment))
    .join('/');

  return parsed.toString();
}

export function redactText(text: string): string {
  return text.replace(/https?:\/\/[^\s"'\\]+/gi, (match) => redactUrl(match));
}

export function redactUnknown(value: unknown): unknown {
  if (typeof value === 'string') {
    return redactText(value);
  }
  if (value instanceof Error) {
    const redacted = new Error(redactText(value.message));
    redacted.name = value.name;
    if (value.stack) {
      redacted.stack = redactText(value.stack);
    }
    return redacted;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => redactUnknown(entry));
  }
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      output[key] = redactUnknown(entry);
    }
    return output;
  }
  return value;
}
