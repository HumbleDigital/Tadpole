// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import {
  getAddressDecoder,
  getAddressEncoder,
  getBooleanDecoder,
  getBooleanEncoder,
  getStructDecoder,
  getStructEncoder,
  getI32Decoder,
  getI32Encoder,
  getI64Decoder,
  getI64Encoder,
  getU128Decoder,
  getU128Encoder,
  getU16Decoder,
  getU16Encoder,
  getU32Decoder,
  getU32Encoder,
  getU64Decoder,
  getU64Encoder,
  getU8Decoder,
  getU8Encoder,
  type Address,
  type ReadonlyUint8Array,
} from '@solana/kit';

export const addressDecoder = getAddressDecoder();
export const addressEncoder = getAddressEncoder();
export const u8Decoder = getU8Decoder();
export const u8Encoder = getU8Encoder();
export const u16Decoder = getU16Decoder();
export const u16Encoder = getU16Encoder();
export const u32Decoder = getU32Decoder();
export const u32Encoder = getU32Encoder();
export const u64Decoder = getU64Decoder();
export const u64Encoder = getU64Encoder();
export const u128Decoder = getU128Decoder();
export const u128Encoder = getU128Encoder();
export const i32Decoder = getI32Decoder();
export const i32Encoder = getI32Encoder();
export const i64Decoder = getI64Decoder();
export const i64Encoder = getI64Encoder();
export const boolDecoder = getBooleanDecoder();
export const boolEncoder = getBooleanEncoder();

export function encodedBytes(value: ArrayLike<number>): Uint8Array {
  return value instanceof Uint8Array ? value : Uint8Array.from(value);
}

export function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

export function readDiscriminator(data: Uint8Array): Uint8Array | undefined {
  if (data.length < 8) return undefined;
  return data.subarray(0, 8);
}

export function decodeAddress(bytes: ReadonlyUint8Array, offset = 0): Address {
  return addressDecoder.decode(bytes, offset);
}

export { getStructDecoder, getStructEncoder };
