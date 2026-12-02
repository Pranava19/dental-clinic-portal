process.env.PG_POOL_MAX = '1';

const { withTenant, queryNoTenant } = await import('../../src/db/withTenant.js');
const { pool, closePool } = await import('../../src/db/pool.js');
const { AppError } = await import('../../src/utils/errors.js');
const { seedTwoClinics, closeOwnerPool } = await import('../helpers/db.js');

let seed;

beforeAll(async () => {
  seed = await seedTwoClinics();
});

afterAll(async () => {
  await closePool();
  await closeOwnerPool();
});

describe('RLS & withTenant isolation', () => {
  test('context A sees only A patients and context B sees only B patients', async () => {
    const resA = await withTenant(
      { clinicId: seed.clinicA.id, role: 'DOCTOR' },
      (client) => client.query('SELECT id, clinic_id FROM patients')
    );
    const resB = await withTenant(
      { clinicId: seed.clinicB.id, role: 'DOCTOR' },
      (client) => client.query('SELECT id, clinic_id FROM patients')
    );

    expect(resA.rows.some((r) => r.id === seed.patientsA[0].id)).toBe(true);
    expect(resA.rows.every((r) => r.clinic_id === seed.clinicA.id)).toBe(true);

    expect(resB.rows.some((r) => r.id === seed.patientsB[0].id)).toBe(true);
    expect(resB.rows.every((r) => r.clinic_id === seed.clinicB.id)).toBe(true);
  });

  test('queryNoTenant on patients returns 0 rows', async () => {
    const res = await queryNoTenant('SELECT id FROM patients');
    expect(res.rows).toHaveLength(0);
  });

  test('inserting a patient with the other clinic_id is rejected', async () => {
    await expect(
      withTenant({ clinicId: seed.clinicA.id, role: 'DOCTOR' }, (client) =>
        client.query(
          `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
           VALUES ($1, 'Cross Tenant', '+919811112222', $2)`,
          [seed.clinicB.id, seed.doctorB.id]
        )
      )
    ).rejects.toMatchObject({ code: '42501' });
  });

  test('with PG_POOL_MAX=1, no tenant context leaks across pooled connections', async () => {
    expect(pool.options.max).toBe(1);

    await withTenant({ clinicId: seed.clinicA.id, role: 'DOCTOR' }, (client) =>
      client.query('SELECT 1')
    );

    const check = await queryNoTenant('SELECT app_clinic_id() AS cid, app_role() AS role');
    expect(check.rows[0].cid).toBeNull();
    expect(check.rows[0].role).toBeNull();
  });

  test('error inside fn rolls back transaction and releases client cleanly', async () => {
    const phone = `+919877${String(Math.floor(100000 + Math.random() * 899999))}`;

    await expect(
      withTenant({ clinicId: seed.clinicA.id, role: 'DOCTOR' }, async (client) => {
        await client.query(
          `INSERT INTO patients (full_name, phone_e164, created_by)
           VALUES ('Rolled Back Patient', $1, $2)`,
          [phone, seed.doctorA.id]
        );
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');

    expect(pool.waitingCount).toBe(0);
    expect(pool.totalCount).toBeLessThanOrEqual(1);
    expect(pool.idleCount).toBe(pool.totalCount);

    const after = await withTenant({ clinicId: seed.clinicA.id, role: 'DOCTOR' }, (client) =>
      client.query('SELECT id FROM patients WHERE phone_e164 = $1', [phone])
    );
    expect(after.rows).toHaveLength(0);
  });

  test('invalid clinicId or role is rejected before any DB call', async () => {
    await expect(
      withTenant({ clinicId: 'not-a-uuid', role: 'DOCTOR' }, () => Promise.resolve())
    ).rejects.toBeInstanceOf(AppError);

    await expect(
      withTenant({ clinicId: seed.clinicA.id, role: 'ADMIN' }, () => Promise.resolve())
    ).rejects.toBeInstanceOf(AppError);

    await expect(
      withTenant({ clinicId: seed.clinicA.id, role: 'SUPERUSER' }, () => Promise.resolve())
    ).rejects.toMatchObject({ status: 500, code: 'INTERNAL' });
  });
});
