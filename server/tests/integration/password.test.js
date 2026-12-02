import { getDummyHash, hashPassword, verifyPassword } from '../../src/utils/password.js';

describe('password hashing (scrypt)', () => {
  test('hashes and verifies matching password, rejects wrong password', async () => {
    const hash = await hashPassword('CorrectHorseBatteryStaple!');
    expect(hash.startsWith('scrypt$32768$8$1$')).toBe(true);
    expect(await verifyPassword('CorrectHorseBatteryStaple!', hash)).toBe(true);
    expect(await verifyPassword('WrongPassword', hash)).toBe(false);
  });

  test('two hashes of the same password differ due to random salt', async () => {
    const h1 = await hashPassword('SamePassword123!');
    const h2 = await hashPassword('SamePassword123!');
    expect(h1).not.toBe(h2);
  });

  test('malformed stored values return false and never throw', async () => {
    const malformed = [
      '',
      null,
      undefined,
      12345,
      'bcrypt$10$abc$def',
      'scrypt$32768$8$1$onlyfiveparts',
      'scrypt$0$8$1$AAAA$BBBB',
      'scrypt$notanumber$8$1$AAAA$BBBB',
      'scrypt$32768$8$1$!!!$???',
    ];
    for (const val of malformed) {
      await expect(verifyPassword('any-password', val)).resolves.toBe(false);
    }
  });

  test('absurd N above 131072 is rejected', async () => {
    const absurd = 'scrypt$262144$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';
    await expect(verifyPassword('any-password', absurd)).resolves.toBe(false);
  });

  test('getDummyHash returns a valid scrypt hash', async () => {
    const dummy = await getDummyHash();
    expect(dummy.startsWith('scrypt$32768$8$1$')).toBe(true);
  });
});
