// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import type { Address } from '@solana/kit';
import type { VenueId } from '../types.js';

export type VenueErrorCode =
  | 'unknownOwner'
  | 'wrongDiscriminator'
  | 'truncatedData'
  | 'decodeFailed'
  | 'missingAccount'
  | 'wrongVaultOwner'
  | 'unknownDecimals'
  | 'missingMint'
  | 'orientationMismatch'
  | 'zeroReserve'
  | 'completePool';

export class VenueError extends Error {
  override readonly name = 'VenueError';
  readonly code: VenueErrorCode;
  readonly venue: VenueId | undefined;
  readonly pool: Address | undefined;

  constructor(
    code: VenueErrorCode,
    message: string,
    details: { venue?: VenueId; pool?: Address } = {},
  ) {
    super(message);
    this.code = code;
    this.venue = details.venue;
    this.pool = details.pool;
  }
}

export type VenueResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: VenueError };

export function ok<T>(value: T): VenueResult<T> {
  return { ok: true, value };
}

export function err<T = never>(error: VenueError): VenueResult<T> {
  return { ok: false, error };
}
