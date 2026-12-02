import { MAX_PAISE, paiseSchema, parsePaise } from '../../src/utils/money.js';

describe('money utils (paise)', () => {
  test('parsePaise accepts safe integers and integer strings', () => {
    expect(parsePaise(0)).toBe(0);
    expect(parsePaise(150000)).toBe(150000);
    expect(parsePaise('0')).toBe(0);
    expect(parsePaise('500000')).toBe(500000);
    expect(parsePaise(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    expect(parsePaise(123n)).toBe(123);
  });

  test('parsePaise rejects floats, non-numeric strings, and values exceeding MAX_SAFE_INTEGER', () => {
    expect(() => parsePaise(12.5)).toThrow();
    expect(() => parsePaise('12.5')).toThrow();
    expect(() => parsePaise('abc')).toThrow();
    expect(() => parsePaise('9007199254740992')).toThrow(); // MAX_SAFE_INTEGER + 1
    expect(() => parsePaise(9007199254740992n)).toThrow();
    expect(() => parsePaise(null)).toThrow();
  });

  test('paiseSchema accepts 0..MAX_PAISE integers and rejects invalid inputs', () => {
    expect(paiseSchema.safeParse(0).success).toBe(true);
    expect(paiseSchema.safeParse(MAX_PAISE).success).toBe(true);
    expect(paiseSchema.safeParse(MAX_PAISE + 1).success).toBe(false);
    expect(paiseSchema.safeParse(-1).success).toBe(false);
    expect(paiseSchema.safeParse(100.5).success).toBe(false);
    expect(paiseSchema.safeParse('1000').success).toBe(false);
  });
});
