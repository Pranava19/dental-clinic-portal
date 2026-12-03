import crypto from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';
import { withTenant } from '../../src/db/withTenant.js';
import { buildS3Client, setS3ClientForTests } from '../../src/storage/s3.js';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';
const PASS = 'MediaTestPass!2026';
let passwordHash;

const s3Store = new Map();

function installMockS3() {
  const client = buildS3Client();
  client.send = async (cmd) => {
    const name = cmd.constructor.name;
    const input = cmd.input;

    if (name === 'CopyObjectCommand') {
      const source = decodeURIComponent(input.CopySource);
      const slash = source.indexOf('/');
      const srcKey = source.slice(slash + 1);
      const item = s3Store.get(srcKey);
      if (!item) {
        const err = new Error('NoSuchKey');
        err.name = 'NoSuchKey';
        throw err;
      }
      s3Store.set(input.Key, { ...item });
      return {};
    }

    if (name === 'HeadObjectCommand') {
      const item = s3Store.get(input.Key);
      if (!item) {
        const err = new Error('NotFound');
        err.name = 'NotFound';
        throw err;
      }
      return {
        ContentLength: item.body.length,
        ContentType: item.contentType,
      };
    }

    if (name === 'GetObjectCommand') {
      const item = s3Store.get(input.Key);
      if (!item) {
        const err = new Error('NoSuchKey');
        err.name = 'NoSuchKey';
        throw err;
      }
      let slice = item.body;
      if (input.Range) {
        const m = /^bytes=(\d+)-(\d+)$/.exec(input.Range);
        if (m) {
          slice = item.body.subarray(Number(m[1]), Number(m[2]) + 1);
        }
      }
      return {
        Body: {
          transformToByteArray: async () => new Uint8Array(slice),
        },
      };
    }

    if (name === 'DeleteObjectCommand') {
      s3Store.delete(input.Key);
      return {};
    }

    throw new Error(`Unexpected S3 command in test mock: ${name}`);
  };
  setS3ClientForTests(client);
}

beforeAll(async () => {
  passwordHash = await hashPassword(PASS);
  installMockS3();
});

afterEach(() => {
  s3Store.clear();
});

afterAll(async () => {
  setS3ClientForTests(null);
  await closePool();
  await closeOwnerPool();
});

async function createClinicSetup() {
  const tag = crypto.randomUUID().slice(0, 8);
  const clinic = (
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id', [`Media Clinic ${tag}`])
  ).rows[0];
  const doctor = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Dr. Media', 'DOCTOR', $3) RETURNING id, email`,
      [clinic.id, `doc-md-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const assistant = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Asst Media', 'ASSISTANT', $3) RETURNING id, email`,
      [clinic.id, `asst-md-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const patient = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, 'Media Patient', '+919866600011', $2) RETURNING id`,
      [clinic.id, doctor.id]
    )
  ).rows[0];
  return { clinic, doctor, assistant, patient };
}

async function loginCookie(email) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password: PASS });
  return res.headers['set-cookie'].find((c) => c.startsWith('access_token=')).split(';')[0];
}

const VALID_MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(32)]);
const VALID_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

describe('Media Vault API', () => {
  test('1. full valid upload handshake -> ACTIVE, pending deleted, confirm idempotent', async () => {
    const { clinic, assistant, patient } = await createClinicSetup();
    const asstCookie = await loginCookie(assistant.email);

    const up = await request(app)
      .post(`/api/v1/patients/${patient.id}/media/uploads`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({
        kind: 'VIDEO',
        mimeType: 'video/mp4',
        sizeBytes: VALID_MP4.length,
        phase: 'PRE_OP',
        teeth: [36],
      });
    expect(up.status).toBe(201);
    expect(up.body.uploadUrl).toContain(`pending/${clinic.id}/${up.body.mediaId}`);
    expect(up.body.method).toBe('PUT');

    const pendingKey = `pending/${clinic.id}/${up.body.mediaId}`;
    s3Store.set(pendingKey, { body: VALID_MP4, contentType: 'video/mp4' });

    const conf1 = await request(app)
      .post(`/api/v1/media/${up.body.mediaId}/confirm`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie]);
    expect(conf1.status).toBe(200);
    expect(conf1.body.media.status).toBe('ACTIVE');
    expect(conf1.body.media.teeth).toEqual([36]);
    expect(s3Store.has(pendingKey)).toBe(false);
    expect(s3Store.has(`media/${clinic.id}/${up.body.mediaId}`)).toBe(true);

    const conf2 = await request(app)
      .post(`/api/v1/media/${up.body.mediaId}/confirm`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie]);
    expect(conf2.status).toBe(200);
    expect(conf2.body.media.status).toBe('ACTIVE');
  });

  test('2. validation & rejection: over cap 400, bad mime 400, missing S3 409, size mismatch 422, spoofed magic 422', async () => {
    const { clinic, assistant, patient } = await createClinicSetup();
    const asstCookie = await loginCookie(assistant.email);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${patient.id}/media/uploads`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ kind: 'VIDEO', mimeType: 'video/mp4', sizeBytes: 209715201 })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${patient.id}/media/uploads`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ kind: 'PHOTO', mimeType: 'image/png', sizeBytes: 15728641 })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${patient.id}/media/uploads`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ kind: 'VIDEO', mimeType: 'video/quicktime', sizeBytes: 1000 })
      ).status
    ).toBe(400);

    // Missing S3 object -> 409 UPLOAD_NOT_FOUND
    const u1 = await request(app)
      .post(`/api/v1/patients/${patient.id}/media/uploads`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ kind: 'PHOTO', mimeType: 'image/png', sizeBytes: VALID_PNG.length });
    const c1 = await request(app)
      .post(`/api/v1/media/${u1.body.mediaId}/confirm`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie]);
    expect(c1.status).toBe(409);
    expect(c1.body.error.code).toBe('UPLOAD_NOT_FOUND');

    // Wrong byte length -> 422 UPLOAD_MISMATCH + REJECTED
    s3Store.set(`pending/${clinic.id}/${u1.body.mediaId}`, {
      body: Buffer.concat([VALID_PNG, Buffer.from([1, 2, 3])]),
      contentType: 'image/png',
    });
    const c2 = await request(app)
      .post(`/api/v1/media/${u1.body.mediaId}/confirm`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie]);
    expect(c2.status).toBe(422);
    expect(c2.body.error.code).toBe('UPLOAD_MISMATCH');
    const row2 = (await ownerQuery('SELECT status FROM media WHERE id = $1', [u1.body.mediaId])).rows[0];
    expect(row2.status).toBe('REJECTED');

    // Spoofed magic bytes (text as image/png) -> 422 UPLOAD_MISMATCH + REJECTED
    const spoofed = Buffer.from('not a png!');
    const u2 = await request(app)
      .post(`/api/v1/patients/${patient.id}/media/uploads`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ kind: 'PHOTO', mimeType: 'image/png', sizeBytes: spoofed.length });
    s3Store.set(`pending/${clinic.id}/${u2.body.mediaId}`, {
      body: spoofed,
      contentType: 'image/png',
    });
    const c3 = await request(app)
      .post(`/api/v1/media/${u2.body.mediaId}/confirm`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie]);
    expect(c3.status).toBe(422);
    expect(c3.body.error.code).toBe('UPLOAD_MISMATCH');
    const row3 = (await ownerQuery('SELECT status FROM media WHERE id = $1', [u2.body.mediaId])).rows[0];
    expect(row3.status).toBe('REJECTED');
  });

  test('3. playback URL, PATCH metadata/teeth, filtering, RBAC/RLS, and soft delete', async () => {
    const a = await createClinicSetup();
    const b = await createClinicSetup();
    const docA = await loginCookie(a.doctor.email);
    const asstA = await loginCookie(a.assistant.email);
    const docB = await loginCookie(b.doctor.email);

    const up = await request(app)
      .post(`/api/v1/patients/${a.patient.id}/media/uploads`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .send({
        kind: 'PHOTO',
        mimeType: 'image/png',
        sizeBytes: VALID_PNG.length,
        phase: 'OTHER',
        teeth: [11],
      });
    const mediaId = up.body.mediaId;

    // Pending -> access-url 404
    expect(
      (
        await request(app)
          .post(`/api/v1/media/${mediaId}/access-url`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
      ).status
    ).toBe(404);

    s3Store.set(`pending/${a.clinic.id}/${mediaId}`, { body: VALID_PNG, contentType: 'image/png' });
    await request(app)
      .post(`/api/v1/media/${mediaId}/confirm`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA]);

    // Active -> access-url 200 + audit
    const acc = await request(app)
      .post(`/api/v1/media/${mediaId}/access-url`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA]);
    expect(acc.status).toBe(200);
    expect(acc.body.url).toContain(`media/${a.clinic.id}/${mediaId}`);

    // ASSISTANT 403 on PATCH and DELETE
    expect(
      (
        await request(app)
          .patch(`/api/v1/media/${mediaId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ phase: 'PRE_OP' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/v1/media/${mediaId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
      ).status
    ).toBe(403);

    // Defense-in-depth RLS: ASSISTANT direct SQL update to DELETED fails 42501
    await expect(
      withTenant({ clinicId: a.clinic.id, role: 'ASSISTANT' }, (client) =>
        client.query("UPDATE media SET status = 'DELETED' WHERE id = $1", [mediaId])
      )
    ).rejects.toMatchObject({ code: '42501' });

    // Cross-tenant 404
    expect(
      (
        await request(app)
          .post(`/api/v1/media/${mediaId}/access-url`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docB])
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .patch(`/api/v1/media/${mediaId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docB])
          .send({ phase: 'PRE_OP' })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .delete(`/api/v1/media/${mediaId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docB])
      ).status
    ).toBe(404);

    // DOCTOR PATCH phase + teeth + sharedWithPatient and list filters
    const patched = await request(app)
      .patch(`/api/v1/media/${mediaId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ phase: 'PRE_OP', teeth: [36], sharedWithPatient: true });
    expect(patched.status).toBe(200);
    expect(patched.body.media.teeth).toEqual([36]);
    expect(patched.body.media.sharedWithPatient).toBe(true);

    const listMatch = await request(app)
      .get(`/api/v1/patients/${a.patient.id}/media`)
      .query({ tooth: 36, phase: 'PRE_OP' })
      .set('Cookie', [asstA]);
    expect(listMatch.status).toBe(200);
    expect(listMatch.body.media).toHaveLength(1);

    const listMiss = await request(app)
      .get(`/api/v1/patients/${a.patient.id}/media`)
      .query({ tooth: 11 })
      .set('Cookie', [asstA]);
    expect(listMiss.body.media).toHaveLength(0);

    // DOCTOR DELETE -> 204, then access-url 404
    const del = await request(app)
      .delete(`/api/v1/media/${mediaId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA]);
    expect(del.status).toBe(204);
    expect(
      (
        await request(app)
          .post(`/api/v1/media/${mediaId}/access-url`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
      ).status
    ).toBe(404);

    const audits = (
      await ownerQuery(
        'SELECT action FROM audit_logs WHERE clinic_id = $1 AND patient_id = $2',
        [a.clinic.id, a.patient.id]
      )
    ).rows.map((r) => r.action);
    expect(audits).toEqual(
      expect.arrayContaining([
        'MEDIA_UPLOAD_REQUEST',
        'MEDIA_CONFIRM',
        'MEDIA_PLAYBACK_URL',
        'MEDIA_UPDATE',
        'MEDIA_LIST_VIEW',
        'MEDIA_DELETE',
      ])
    );
  });
});
