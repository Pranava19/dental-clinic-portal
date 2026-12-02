import { withTenant } from '../../src/db/withTenant.js';
import { closePool } from '../../src/db/pool.js';
import { seedTwoClinics, closeOwnerPool } from '../helpers/db.js';

let seed;

beforeAll(async () => {
  seed = await seedTwoClinics();
});

afterAll(async () => {
  await closePool();
  await closeOwnerPool();
});

describe('Atomic registration number generation', () => {
  test('50 concurrent patient inserts produce 50 distinct valid reg_no values', async () => {
    const tasks = Array.from({ length: 50 }, (_, i) => {
      const isA = i % 2 === 0;
      const clinicId = isA ? seed.clinicA.id : seed.clinicB.id;
      const createdBy = isA ? seed.doctorA.id : seed.doctorB.id;
      const phone = `+9197${String(10000000 + i)}`;

      return withTenant({ clinicId, role: 'ASSISTANT' }, async (client) => {
        const res = await client.query(
          `INSERT INTO patients (full_name, phone_e164, created_by)
           VALUES ($1, $2, $3)
           RETURNING reg_no`,
          [`Concurrent Patient ${i}`, phone, createdBy]
        );
        return res.rows[0].reg_no;
      });
    });

    const regNos = await Promise.all(tasks);
    expect(regNos).toHaveLength(50);

    const unique = new Set(regNos);
    expect(unique.size).toBe(50);

    for (const regNo of regNos) {
      expect(regNo).toMatch(/^DN-\d{4}-\d{4,}$/);
    }
  });
});
