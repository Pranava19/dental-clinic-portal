import { describe, expect, test } from 'vitest';
import { formatDateOnly, formatPaise, rupeesToPaise } from '../utils/format.js';

describe('format utilities', () => {
  test('formatPaise formats integer paise as INR', () => {
    expect(formatPaise(0)).toBe('₹0.00');
    expect(formatPaise(150000)).toBe('₹1,500.00');
    expect(formatPaise(15000000)).toBe('₹1,50,000.00');
  });

  test('rupeesToPaise parses valid decimals and rejects invalid inputs', () => {
    expect(rupeesToPaise('0')).toBe(0);
    expect(rupeesToPaise('1500')).toBe(150000);
    expect(rupeesToPaise('1500.5')).toBe(150050);
    expect(rupeesToPaise('1500.05')).toBe(150005);
    expect(rupeesToPaise('19.99')).toBe(1999);
    expect(rupeesToPaise('10.123')).toBeNull();
    expect(rupeesToPaise('-10')).toBeNull();
    expect(rupeesToPaise('abc')).toBeNull();
    expect(rupeesToPaise('')).toBeNull();
  });

  test('formatDateOnly never shifts YYYY-MM-DD across timezones', () => {
    expect(formatDateOnly('2026-01-15')).toBe('15 Jan 2026');
    expect(formatDateOnly('1990-01-01')).toBe('1 Jan 1990');
    expect(formatDateOnly(null)).toBe('—');
  });
});
