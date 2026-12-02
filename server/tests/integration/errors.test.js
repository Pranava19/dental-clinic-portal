import { AppError, mapPgError } from '../../src/utils/errors.js';

describe('mapPgError', () => {
  test.each(['22P02', '22007', '22003'])('maps %s to 400 VALIDATION_ERROR', (code) => {
    const err = mapPgError({ code, message: 'raw pg syntax details for table foo' });
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.message).not.toContain('table foo');
  });

  test('maps 42501 to 403 FORBIDDEN', () => {
    const err = mapPgError({ code: '42501', message: 'permission denied for table patients' });
    expect(err.status).toBe(403);
    expect(err.code).toBe('FORBIDDEN');
    expect(err.message).not.toContain('patients');
  });

  test('maps 23505 to 409 CONFLICT', () => {
    const err = mapPgError({ code: '23505', message: 'duplicate key value violates unique constraint "users_email_key"' });
    expect(err.status).toBe(409);
    expect(err.code).toBe('CONFLICT');
    expect(err.message).not.toContain('users_email_key');
  });

  test('maps 23503 to 422 BUSINESS_RULE', () => {
    const err = mapPgError({ code: '23503', message: 'violates foreign key constraint' });
    expect(err.status).toBe(422);
    expect(err.code).toBe('BUSINESS_RULE');
  });

  test('maps 23514 to 422 BUSINESS_RULE preserving trigger message', () => {
    const err = mapPgError({ code: '23514', message: 'payment outside plan balance' });
    expect(err.status).toBe(422);
    expect(err.code).toBe('BUSINESS_RULE');
    expect(err.message).toBe('payment outside plan balance');
  });

  test('maps 23502 to 422 BUSINESS_RULE with generic message', () => {
    const err = mapPgError({ code: '23502', message: 'null value in column "full_name" violates not-null constraint' });
    expect(err.status).toBe(422);
    expect(err.code).toBe('BUSINESS_RULE');
    expect(err.message).not.toContain('full_name');
  });

  test('maps unknown code to 500 INTERNAL without leaking original message', () => {
    const err = mapPgError({ code: '42P01', message: 'relation "secret_table" does not exist' });
    expect(err.status).toBe(500);
    expect(err.code).toBe('INTERNAL');
    expect(err.message).toBe('Internal server error');
    expect(err.message).not.toContain('secret_table');
  });
});
