import { z } from 'zod';

export function isValidFdi(value) {
  if (!Number.isInteger(value)) return false;
  const quadrant = Math.trunc(value / 10);
  const tooth = value % 10;
  return quadrant >= 1 && quadrant <= 4 && tooth >= 1 && tooth <= 8;
}

export const fdiSchema = z
  .number({
    invalid_type_error: 'Tooth must be a valid FDI integer',
  })
  .int('Tooth must be an integer')
  .refine(isValidFdi, 'Invalid FDI tooth number (valid: 11-18, 21-28, 31-38, 41-48)');
