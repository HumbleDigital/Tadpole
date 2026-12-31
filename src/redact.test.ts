// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, it } from 'vitest';
import { redactText, redactUnknown, redactUrl } from './redact.js';

describe('redactUrl', () => {
  it('strips query credentials, userinfo, and path tokens', () => {
    const redacted = redactUrl(
      'https://user:s3cret@rpc.example.com/v1/abcdEFGHijklMNOP1234?api_key=super-secret-key&foo=bar',
    );
    expect(redacted).not.toContain('s3cret');
    expect(redacted).not.toContain('super-secret-key');
    expect(redacted).not.toContain('abcdEFGHijklMNOP1234');
    expect(redacted).not.toContain('user:');
    expect(redacted).toContain('REDACTED');
  });

  it('redacts URLs embedded in error text', () => {
    const text = redactText(
      'connect failed for https://rpc.example.com/?token=leaked-token-value-123',
    );
    expect(text).not.toContain('leaked-token-value-123');
    expect(text).toContain('REDACTED');
  });

  it('walks nested objects and errors', () => {
    const error = new Error('bad https://host.example/?api_key=zzz-secret');
    const redacted = redactUnknown({ error, nested: { url: 'https://x/?key=abc' } });
    expect(JSON.stringify(redacted)).not.toContain('zzz-secret');
    expect(JSON.stringify(redacted)).not.toContain('abc');
  });
});
