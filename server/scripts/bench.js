import pg from 'pg';
import { hashPassword } from '../src/utils/password.js';

function getDbUrl() {
  const idx = process.argv.indexOf('--db-url');
  const raw = idx !== -1 ? process.argv[idx + 1] : process.env.BENCH_DATABASE_URL;
  if (!raw) {
    console.error('Usage: node scripts/bench.js --db-url <postgres_url> (or set BENCH_DATABASE_URL)');
    process.exit(1);
  }
  const parsed = new URL(raw);
  const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
  if (dbName === 'dental' || dbName === 'dental_portal') {
    console.error(`Refusing to run benchmark against protected database "${dbName}".`);
    process.exit(1);
  }
  return raw;
}

const FIRST_NAMES = Array.from({ length: 250 }, (_, i) => `First${String(i).padStart(3, '0')}`);
const LAST_NAMES = [
  'Sharma', 'Patel', 'Reddy', 'Nair', 'Iyer', 'Gupta', 'Verma', 'Singh', 'Kumar', 'Mehta',
  'Joshi', 'Kulkarni', 'Desai', 'Rao', 'Menon', 'Pillai', 'Chopra', 'Malhotra', 'Bhatia', 'Bose',
  ...Array.from({ length: 230 }, (_, i) => `Last${String(i).padStart(3, '0')}`),
];

function extractScanNodes(node, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (node['Node Type']) {
    const idx = node['Index Name'] ? `${node['Node Type']} (${node['Index Name']})` : node['Node Type'];
    acc.push(idx);
  }
  if (Array.isArray(node.Plans)) {
    for (const child of node.Plans) extractScanNodes(child, acc);
  }
  return acc;
}

async function measureExplain(client, label, sql, params = []) {
  // 1 warm-up dry run
  await client.query(sql, params);
  const { rows } = await client.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`, params);
  const planRoot = rows[0]['QUERY PLAN'][0];
  const execMs = Number(planRoot['Execution Time']);
  const rootPlan = planRoot.Plan;
  const sharedHit = rootPlan['Shared Hit Blocks'] || 0;
  const sharedRead = rootPlan['Shared Read Blocks'] || 0;
  const nodes = extractScanNodes(rootPlan).slice(0, 3).join(' -> ');
  return {
    label,
    execMs,
    nodes,
    buffers: `hit=${sharedHit}, read=${sharedRead}`,
    pass: execMs < 20,
  };
}

async function main() {
  const dbUrl = getDbUrl();
  const client = new pg.Client({ connectionString: dbUrl });
  await client.connect();

  try {
    console.log('Ensuring dental_app role exists for RLS benchmark...');
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dental_app') THEN
          CREATE ROLE dental_app NOLOGIN NOBYPASSRLS;
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO dental_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO dental_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO dental_app;
    `);

    const passwordHash = await hashPassword('BenchPass!2026');
    const clinics = [];
    const doctors = [];

    console.log('Seeding 3 clinics and 3 doctors...');
    for (let c = 1; c <= 3; c++) {
      const { rows: cRows } = await client.query(
        'INSERT INTO clinics (name) VALUES ($1) RETURNING id',
        [`Bench Clinic ${c}`]
      );
      const clinicId = cRows[0].id;
      const { rows: uRows } = await client.query(
        `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
         VALUES ($1, $2, $3, 'DOCTOR', $4) RETURNING id`,
        [clinicId, `doc${c}@bench.test`, `Dr. Bench ${c}`, passwordHash]
      );
      clinics.push(clinicId);
      doctors.push(uRows[0].id);
    }

    console.log('Seeding 100,000 patients...');
    const TOTAL_PATIENTS = 100_000;
    const PATIENT_BATCH = 2_500;
    const samplePatientsClinic0 = [];
    let targetPatientClinic0 = null;

    for (let offset = 0; offset < TOTAL_PATIENTS; offset += PATIENT_BATCH) {
      const cIds = [];
      const names = [];
      const phones = [];
      const creators = [];
      for (let i = 0; i < PATIENT_BATCH; i++) {
        const idx = offset + i;
        const cIdx = idx % 3;
        cIds.push(clinics[cIdx]);
        creators.push(doctors[cIdx]);
        const f = FIRST_NAMES[idx % FIRST_NAMES.length];
        const l = LAST_NAMES[Math.floor(idx / FIRST_NAMES.length) % LAST_NAMES.length];
        names.push(idx === 0 ? 'Aarav Sharma' : `${f} ${l}`);
        phones.push(`+91${String(9000000000 + idx)}`);
      }
      const { rows: inserted } = await client.query(
        `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
         SELECT * FROM UNNEST($1::uuid[], $2::text[], $3::text[], $4::uuid[])
         RETURNING id, clinic_id, reg_no, phone_e164, full_name`,
        [cIds, names, phones, creators]
      );
      for (const r of inserted) {
        if (r.clinic_id === clinics[0]) {
          if (!targetPatientClinic0) targetPatientClinic0 = r;
          if (samplePatientsClinic0.length < 20_000) samplePatientsClinic0.push(r.id);
        }
      }
    }

    console.log('Seeding 20,000 treatment plans...');
    const planIds = [];
    const PLAN_BATCH = 2_000;
    for (let offset = 0; offset < 20_000; offset += PLAN_BATCH) {
      const cIds = [];
      const pIds = [];
      const titles = [];
      const ests = [];
      const creators = [];
      for (let i = 0; i < PLAN_BATCH; i++) {
        const pId = samplePatientsClinic0[(offset + i) % samplePatientsClinic0.length];
        cIds.push(clinics[0]);
        pIds.push(pId);
        titles.push(`Plan #${offset + i}`);
        ests.push(500_000);
        creators.push(doctors[0]);
      }
      const { rows } = await client.query(
        `INSERT INTO treatment_plans (clinic_id, patient_id, title, estimate_paise, created_by)
         SELECT * FROM UNNEST($1::uuid[], $2::uuid[], $3::text[], $4::bigint[], $5::uuid[])
         RETURNING id, patient_id`,
        [cIds, pIds, titles, ests, creators]
      );
      for (const r of rows) planIds.push({ id: r.id, patientId: r.patient_id });
    }

    console.log('Seeding 60,000 payments (batched 500 plans per tx)...');
    const PAY_PLAN_BATCH = 500;
    for (let offset = 0; offset < planIds.length; offset += PAY_PLAN_BATCH) {
      const chunk = planIds.slice(offset, offset + PAY_PLAN_BATCH);
      const chunkPlanIds = chunk.map((p) => p.id);
      const chunkPatientIds = chunk.map((p) => p.patientId);
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO payments (clinic_id, patient_id, plan_id, amount_paise, method, idempotency_key, received_by)
         SELECT $1, t.pat_id, t.p_id, 100000, 'UPI', gen_random_uuid(), $2
         FROM UNNEST($3::uuid[], $4::uuid[]) AS t(p_id, pat_id)
         CROSS JOIN generate_series(1, 3)`,
        [clinics[0], doctors[0], chunkPlanIds, chunkPatientIds]
      );
      await client.query('COMMIT');
    }

    console.log('Seeding 50,000 pending follow-ups...');
    const FU_BATCH = 5_000;
    for (let offset = 0; offset < 50_000; offset += FU_BATCH) {
      const cIds = [];
      const pIds = [];
      const kinds = [];
      const offsets = [];
      const creators = [];
      for (let i = 0; i < FU_BATCH; i++) {
        cIds.push(clinics[0]);
        pIds.push(samplePatientsClinic0[(offset + i) % samplePatientsClinic0.length]);
        kinds.push((offset + i) % 2 === 0 ? 'SITTING' : 'RECALL');
        // Mix of overdue (-30..-1) and upcoming (1..60)
        offsets.push(((offset + i) % 90) - 30);
        creators.push(doctors[0]);
      }
      await client.query(
        `INSERT INTO follow_ups (clinic_id, patient_id, kind, due_date, created_by)
         SELECT c_id, p_id, k, (CURRENT_DATE + d_off), cr
         FROM UNNEST($1::uuid[], $2::uuid[], $3::text[], $4::int[], $5::uuid[]) AS t(c_id, p_id, k, d_off, cr)`,
        [cIds, pIds, kinds, offsets, creators]
      );
    }

    console.log('Seeding tooth_events for odontogram benchmark...');
    await client.query(
      `INSERT INTO tooth_events (clinic_id, patient_id, tooth, status, note, recorded_by)
       SELECT $1, $2, fdi, 'CARIES', 'Bench event', $3
       FROM UNNEST(ARRAY[16, 26, 36, 46]::smallint[]) AS fdi`,
      [clinics[0], targetPatientClinic0.id, doctors[0]]
    );

    console.log('Running ANALYZE...');
    await client.query('ANALYZE');

    console.log('Running warm EXPLAIN (ANALYZE, BUFFERS) as dental_app under RLS...');
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE dental_app');
    await client.query("SELECT set_config('app.clinic_id', $1, true)", [clinics[0]]);
    await client.query("SELECT set_config('app.user_role', 'DOCTOR', true)");
    await client.query("SELECT set_config('pg_trgm.word_similarity_threshold', '0.4', true)");

    const results = [];
    results.push(
      await measureExplain(
        client,
        'Exact reg_no lookup',
        'SELECT id, reg_no, full_name FROM patients WHERE reg_no = $1 LIMIT 20',
        [targetPatientClinic0.reg_no]
      )
    );
    results.push(
      await measureExplain(
        client,
        'Exact phone_e164 lookup',
        'SELECT id, reg_no, full_name FROM patients WHERE phone_e164 = $1 LIMIT 20',
        [targetPatientClinic0.phone_e164]
      )
    );
    results.push(
      await measureExplain(
        client,
        'Trigram name search (Aarav)',
        'SELECT id, reg_no, full_name FROM search_patients_by_name($1)',
        ['Arav Shrma']
      )
    );
    results.push(
      await measureExplain(
        client,
        'Odontogram v_current_teeth',
        'SELECT tooth, status, visit_id, note FROM v_current_teeth WHERE patient_id = $1',
        [targetPatientClinic0.id]
      )
    );
    results.push(
      await measureExplain(
        client,
        'Follow-ups overdue bucket (LIMIT 101)',
        `SELECT f.id, f.kind, f.due_date, p.reg_no, p.full_name
         FROM follow_ups f
         JOIN patients p ON p.id = f.patient_id AND p.clinic_id = f.clinic_id
         WHERE f.status = 'PENDING' AND f.due_date < (now() AT TIME ZONE $1)::date
         ORDER BY f.due_date ASC, p.full_name ASC, f.id ASC
         LIMIT 101`,
        ['Asia/Kolkata']
      )
    );
    await client.query('COMMIT');

    console.log('\n### Benchmark Results (100,000 Patients, RLS Enabled)\n');
    console.log('| Query | Execution Time | Plan / Scan Used | Shared Buffers | Target (< 20 ms) |');
    console.log('| :--- | ---: | :--- | :--- | :---: |');
    for (const r of results) {
      console.log(
        `| ${r.label} | ${r.execMs.toFixed(3)} ms | \`${r.nodes}\` | ${r.buffers} | ${r.pass ? 'PASS' : 'FAIL'} |`
      );
    }

    const failed = results.filter((r) => !r.pass);
    if (failed.length > 0) {
      console.error(`\n${failed.length} benchmark(s) exceeded 20 ms!`);
      process.exitCode = 1;
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
