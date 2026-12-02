import { closeOwnerPool, ownerQuery, seedTwoClinics } from '../helpers/db.js';

let seed;

beforeAll(async () => {
  seed = await seedTwoClinics();
});

afterAll(async () => {
  await closeOwnerPool();
});

describe('Composite FK tenant & parent integrity (design decision 3)', () => {
  test('inserting a visit for clinic A patient with clinic B clinic_id fails (23503)', async () => {
    await expect(
      ownerQuery(
        `INSERT INTO visits (clinic_id, patient_id, created_by)
         VALUES ($1, $2, $3)`,
        [seed.clinicB.id, seed.patientsA[0].id, seed.doctorB.id]
      )
    ).rejects.toMatchObject({ code: '23503' });
  });

  test('inserting a visit whose plan_id belongs to a different patient fails (23503)', async () => {
    const otherPatient = (
      await ownerQuery(
        `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
         VALUES ($1, 'Second Patient', '+919800001122', $2) RETURNING id`,
        [seed.clinicA.id, seed.doctorA.id]
      )
    ).rows[0];

    const plan = (
      await ownerQuery(
        `INSERT INTO treatment_plans (clinic_id, patient_id, title, estimate_paise, created_by)
         VALUES ($1, $2, 'Plan for Other', 10000, $3) RETURNING id`,
        [seed.clinicA.id, otherPatient.id, seed.doctorA.id]
      )
    ).rows[0];

    await expect(
      ownerQuery(
        `INSERT INTO visits (clinic_id, patient_id, plan_id, created_by)
         VALUES ($1, $2, $3, $4)`,
        [seed.clinicA.id, seed.patientsA[0].id, plan.id, seed.doctorA.id]
      )
    ).rejects.toMatchObject({ code: '23503' });
  });

  test('inserting visit_notes whose patient_id does not match the visit fails (23503)', async () => {
    const otherPatient = (
      await ownerQuery(
        `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
         VALUES ($1, 'Mismatch Patient', '+919800001133', $2) RETURNING id`,
        [seed.clinicA.id, seed.doctorA.id]
      )
    ).rows[0];

    const visit = (
      await ownerQuery(
        `INSERT INTO visits (clinic_id, patient_id, created_by)
         VALUES ($1, $2, $3) RETURNING id`,
        [seed.clinicA.id, seed.patientsA[0].id, seed.doctorA.id]
      )
    ).rows[0];

    await expect(
      ownerQuery(
        `INSERT INTO visit_notes (visit_id, version, clinic_id, patient_id, clinical_notes, authored_by)
         VALUES ($1, 1, $2, $3, 'Mismatched', $4)`,
        [visit.id, seed.clinicA.id, otherPatient.id, seed.doctorA.id]
      )
    ).rejects.toMatchObject({ code: '23503' });
  });
});
