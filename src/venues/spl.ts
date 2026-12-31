// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

// Mint and token-account layouts:
// https://github.com/solana-program/token/blob/main/interface/src/state.rs
// Token-2022 keeps the same base Mint (82) and Account (165) prefixes:
// https://github.com/solana-program/token-2022/blob/main/interface/src/state.rs

import {
  address,
  getStructDecoder,
  getStructEncoder,
  getU32Decoder,
  getU32Encoder,
  type Address,
} from '@solana/kit';
import {
  addressDecoder,
  addressEncoder,
  u64Decoder,
  u64Encoder,
  u8Decoder,
  u8Encoder,
} from './codecs.js';
import { VenueError } from './errors.js';

export const TOKEN_PROGRAM_ID = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const TOKEN_2022_PROGRAM_ID = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

export const MINT_BASE_SIZE = 82;
export const TOKEN_ACCOUNT_BASE_SIZE = 165;

const mintDecoder = getStructDecoder([
  ['mintAuthorityOption', getU32Decoder()],
  ['mintAuthority', addressDecoder],
  ['supply', u64Decoder],
  ['decimals', u8Decoder],
  ['isInitialized', u8Decoder],
  ['freezeAuthorityOption', getU32Decoder()],
  ['freezeAuthority', addressDecoder],
]);

const mintEncoder = getStructEncoder([
  ['mintAuthorityOption', getU32Encoder()],
  ['mintAuthority', addressEncoder],
  ['supply', u64Encoder],
  ['decimals', u8Encoder],
  ['isInitialized', u8Encoder],
  ['freezeAuthorityOption', getU32Encoder()],
  ['freezeAuthority', addressEncoder],
]);

const tokenAccountDecoder = getStructDecoder([
  ['mint', addressDecoder],
  ['owner', addressDecoder],
  ['amount', u64Decoder],
]);

const tokenAccountPrefixEncoder = getStructEncoder([
  ['mint', addressEncoder],
  ['owner', addressEncoder],
  ['amount', u64Encoder],
]);

export function isTokenProgram(owner: Address): boolean {
  return owner === TOKEN_PROGRAM_ID || owner === TOKEN_2022_PROGRAM_ID;
}

export function decodeMintDecimals(data: Uint8Array, mint: Address): number {
  if (data.length < MINT_BASE_SIZE) {
    throw new VenueError(
      'truncatedData',
      `Mint account ${mint} is shorter than ${MINT_BASE_SIZE} bytes`,
    );
  }
  const decoded = mintDecoder.decode(data.subarray(0, MINT_BASE_SIZE));
  if (decoded.isInitialized !== 1) {
    throw new VenueError('unknownDecimals', `Mint account ${mint} is not initialized`);
  }
  return decoded.decimals;
}

export function decodeTokenAccountAmount(
  data: Uint8Array,
  vault: Address,
): { mint: Address; amount: bigint } {
  if (data.length < TOKEN_ACCOUNT_BASE_SIZE) {
    throw new VenueError(
      'truncatedData',
      `Token account ${vault} is shorter than ${TOKEN_ACCOUNT_BASE_SIZE} bytes`,
    );
  }
  const decoded = tokenAccountDecoder.decode(data.subarray(0, 72));
  return { mint: decoded.mint, amount: decoded.amount };
}

export function encodeMintAccount(decimals: number): Uint8Array {
  const encoded = mintEncoder.encode({
    mintAuthorityOption: 0,
    mintAuthority: address('11111111111111111111111111111111'),
    supply: 0n,
    decimals,
    isInitialized: 1,
    freezeAuthorityOption: 0,
    freezeAuthority: address('11111111111111111111111111111111'),
  });
  return encoded instanceof Uint8Array ? encoded : Uint8Array.from(encoded);
}

export function encodeTokenAccount(input: {
  mint: Address;
  owner: Address;
  amount: bigint;
}): Uint8Array {
  const prefix = tokenAccountPrefixEncoder.encode(input);
  const data = new Uint8Array(TOKEN_ACCOUNT_BASE_SIZE);
  data.set(prefix instanceof Uint8Array ? prefix : Uint8Array.from(prefix), 0);
  data[108] = 1;
  return data;
}
