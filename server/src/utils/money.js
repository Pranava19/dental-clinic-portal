import { z } from 'zod';

export const MAX_PAISE = 1_000_000_000;

export const paiseSchema = z
  .number({
    required_error: 'Amount in paise is required',
    invalid_type_error: 'Amount in paise must be an integer',
  })
  .int('Amount in paise must be an integer')
  .min(0, 'Amount in paise cannot be negative')
  .max(MAX_PAISE, `Amount in paise cannot exceed ${MAX_PAISE}`);

export function parsePaise(value) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error('Paise value is not a safe integer');
    }
    return value;
  }

  if (typeof value === 'bigint') {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(-Number.MAX_SAFE_INTEGER)) {
      throw new Error('Paise value exceeds MAX_SAFE_INTEGER');
    }
    return Number(value);
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new Error('Paise string must be an integer');
    }
    const big = BigInt(trimmed);
    if (big > BigInt(Number.MAX_SAFE_INTEGER) || big < BigInt(-Number.MAX_SAFE_INTEGER)) {
      throw new Error('Paise value exceeds MAX_SAFE_INTEGER');
    }
    return Number(big);
  }

  throw new Error('Invalid paise value type');
}
