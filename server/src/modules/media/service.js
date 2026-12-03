import crypto from 'node:crypto';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { env } from '../../config/env.js';
import { withTenant } from '../../db/withTenant.js';
import { createPresignedGet, createPresignedPut } from '../../storage/presign.js';
import { getS3Client } from '../../storage/s3.js';
import { verifyMagicBytes } from '../../storage/sniff.js';
import { notFound, unprocessable, uploadMismatch, uploadNotFound } from '../../utils/errors.js';
import { parsePaise } from '../../utils/money.js';
import { writeAudit } from '../audit/queries.js';
import * as queries from './queries.js';

function toMediaDto(row, teeth = []) {
  return {
    id: row.id,
    patientId: row.patient_id,
    visitId: row.visit_id ?? null,
    kind: row.kind,
    phase: row.phase,
    mimeType: row.mime_type,
    sizeBytes: parsePaise(row.size_bytes),
    status: row.status,
    sharedWithPatient: row.shared_with_patient,
    teeth,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
    activatedAt: row.activated_at ?? null,
  };
}

async function bodyToBuffer(body) {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof body.transformToByteArray === 'function') {
    const arr = await body.transformToByteArray();
    return Buffer.from(arr);
  }
  const chunks = [];
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function safeDeleteS3(key) {
  try {
    await getS3Client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  } catch {
    // Best-effort cleanup
  }
}

function isS3NotFound(err) {
  return (
    err?.name === 'NoSuchKey' ||
    err?.name === 'NotFound' ||
    err?.Code === 'NoSuchKey' ||
    err?.$metadata?.httpStatusCode === 404
  );
}

export async function requestUpload(ctx, { actorId, patientId, input, ip }) {
  const mediaId = crypto.randomUUID();
  const objectKey = `media/${ctx.clinicId}/${mediaId}`;
  const pendingKey = `pending/${ctx.clinicId}/${mediaId}`;

  await withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    if (input.visitId) {
      const okVisit = await queries.visitBelongsToPatient(client, input.visitId, patientId);
      if (!okVisit) {
        throw unprocessable('Visit does not belong to this patient');
      }
    }

    await queries.insertPendingMedia(client, {
      id: mediaId,
      patientId,
      visitId: input.visitId ?? null,
      kind: input.kind,
      phase: input.phase,
      objectKey,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      uploadedBy: actorId,
    });

    await queries.insertMediaTeeth(client, {
      patientId,
      mediaId,
      teeth: input.teeth,
    });

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'MEDIA_UPLOAD_REQUEST',
      metadata: {
        mediaId,
        kind: input.kind,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
      },
      ip,
    });
  });

  const uploadUrl = await createPresignedPut({
    objectKey: pendingKey,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    expiresIn: env.MEDIA_UPLOAD_TTL_SECONDS,
  });

  return {
    mediaId,
    uploadUrl,
    method: 'PUT',
    headers: {
      'Content-Type': input.mimeType,
      'Content-Length': String(input.sizeBytes),
    },
    expiresIn: env.MEDIA_UPLOAD_TTL_SECONDS,
  };
}

export async function confirmUpload(ctx, { actorId, mediaId, ip }) {
  const existing = await withTenant(ctx, async (client) => {
    const row = await queries.findMediaById(client, mediaId);
    if (!row) {
      throw notFound('Media record not found');
    }
    if (row.status === 'ACTIVE') {
      const teethRows = await queries.findTeethByMediaIds(client, [row.id]);
      return { alreadyActive: true, row, teeth: teethRows.map((t) => t.tooth) };
    }
    if (row.status !== 'PENDING') {
      throw unprocessable(`Media cannot be confirmed from status ${row.status}`);
    }
    return { alreadyActive: false, row };
  });

  if (existing.alreadyActive) {
    return { media: toMediaDto(existing.row, existing.teeth) };
  }

  const row = existing.row;
  const pendingKey = `pending/${ctx.clinicId}/${row.id}`;
  const destKey = row.object_key;
  const s3 = getS3Client();

  try {
    await s3.send(
      new CopyObjectCommand({
        Bucket: env.S3_BUCKET,
        CopySource: encodeURI(`${env.S3_BUCKET}/${pendingKey}`),
        Key: destKey,
      })
    );
  } catch (err) {
    if (isS3NotFound(err)) {
      throw uploadNotFound();
    }
    throw err;
  }

  let mismatchReason = null;
  try {
    const head = await s3.send(
      new HeadObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: destKey,
      })
    );
    const expectedSize = parsePaise(row.size_bytes);
    if (Number(head.ContentLength) !== expectedSize) {
      mismatchReason = 'size_mismatch';
    } else if (head.ContentType !== row.mime_type) {
      mismatchReason = 'mime_mismatch';
    } else {
      const obj = await s3.send(
        new GetObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: destKey,
          Range: 'bytes=0-4095',
        })
      );
      const buf = await bodyToBuffer(obj.Body);
      if (!verifyMagicBytes(buf, row.mime_type)) {
        mismatchReason = 'magic_bytes_mismatch';
      }
    }
  } finally {
    await safeDeleteS3(pendingKey);
  }

  if (mismatchReason) {
    await safeDeleteS3(destKey);
    await withTenant(ctx, async (client) => {
      await queries.markMediaRejected(client, row.id);
      await writeAudit(client, {
        actorId,
        actorRole: ctx.role,
        patientId: row.patient_id,
        action: 'MEDIA_REJECTED',
        metadata: { mediaId: row.id, reason: mismatchReason },
        ip,
      });
    });
    throw uploadMismatch(`Uploaded file failed verification (${mismatchReason})`);
  }

  const activated = await withTenant(ctx, async (client) => {
    const updated = await queries.markMediaActive(client, row.id);
    const teethRows = await queries.findTeethByMediaIds(client, [row.id]);
    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: row.patient_id,
      action: 'MEDIA_CONFIRM',
      metadata: { mediaId: row.id, kind: row.kind },
      ip,
    });
    return { updated, teeth: teethRows.map((t) => t.tooth) };
  });

  return { media: toMediaDto(activated.updated, activated.teeth) };
}

export async function listMedia(ctx, { actorId, patientId, tooth, kind, phase, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    const rows = await queries.listActiveMedia(client, { patientId, tooth, kind, phase });
    const teethRows = await queries.findTeethByMediaIds(
      client,
      rows.map((r) => r.id)
    );

    const teethByMedia = new Map();
    for (const t of teethRows) {
      if (!teethByMedia.has(t.media_id)) teethByMedia.set(t.media_id, []);
      teethByMedia.get(t.media_id).push(t.tooth);
    }

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'MEDIA_LIST_VIEW',
      metadata: { resultCount: rows.length },
      ip,
    });

    return {
      media: rows.map((r) => ({
        id: r.id,
        patientId: r.patient_id,
        visitId: r.visit_id ?? null,
        kind: r.kind,
        phase: r.phase,
        mimeType: r.mime_type,
        sizeBytes: parsePaise(r.size_bytes),
        sharedWithPatient: r.shared_with_patient,
        teeth: teethByMedia.get(r.id) || [],
        uploadedBy: r.uploaded_by,
        createdAt: r.created_at,
        activatedAt: r.activated_at,
      })),
    };
  });
}

export async function createAccessUrl(ctx, { actorId, mediaId, ip }) {
  const row = await withTenant(ctx, async (client) => {
    const found = await queries.findMediaById(client, mediaId);
    if (!found || found.status !== 'ACTIVE') {
      throw notFound('Media not found');
    }
    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: found.patient_id,
      action: 'MEDIA_PLAYBACK_URL',
      metadata: { mediaId: found.id, kind: found.kind },
      ip,
    });
    return found;
  });

  const url = await createPresignedGet({
    objectKey: row.object_key,
    mimeType: row.mime_type,
    expiresIn: env.MEDIA_ACCESS_TTL_SECONDS,
  });

  return {
    url,
    expiresAt: new Date(Date.now() + env.MEDIA_ACCESS_TTL_SECONDS * 1000).toISOString(),
    mimeType: row.mime_type,
    kind: row.kind,
  };
}

export async function updateMedia(ctx, { actorId, mediaId, fields, ip }) {
  return withTenant(ctx, async (client) => {
    const existing = await queries.findMediaById(client, mediaId);
    if (!existing || existing.status === 'DELETED') {
      throw notFound('Media not found');
    }
    if (existing.status !== 'ACTIVE') {
      throw unprocessable('Only ACTIVE media can be updated');
    }

    const updated = await queries.updateMediaFields(client, mediaId, fields);
    if (fields.teeth !== undefined) {
      await queries.replaceMediaTeeth(client, {
        patientId: existing.patient_id,
        mediaId,
        teeth: fields.teeth,
      });
    }

    const teethRows = await queries.findTeethByMediaIds(client, [mediaId]);

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: existing.patient_id,
      action: 'MEDIA_UPDATE',
      metadata: { mediaId, fields: Object.keys(fields) },
      ip,
    });

    return { media: toMediaDto(updated, teethRows.map((t) => t.tooth)) };
  });
}

export async function deleteMedia(ctx, { actorId, mediaId, ip }) {
  const deleted = await withTenant(ctx, async (client) => {
    const row = await queries.softDeleteMedia(client, mediaId);
    if (!row) {
      throw notFound('Media not found');
    }
    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: row.patient_id,
      action: 'MEDIA_DELETE',
      metadata: { mediaId: row.id },
      ip,
    });
    return row;
  });

  await Promise.all([
    safeDeleteS3(deleted.object_key),
    safeDeleteS3(`pending/${ctx.clinicId}/${deleted.id}`),
  ]);
}
