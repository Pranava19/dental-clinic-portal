# Dental Clinic Portal

A multi-tenant clinical dental EMR, interactive 32-tooth FDI odontogram, multi-sitting treatment & financial ledger, and direct-to-cloud media vault built for chairside speed, strict tenant isolation, and $0 free-tier cloud hosting.

---

## Clinical Problem Solved

General-purpose clinic tools slow down chairside workflows with generic forms, buffered file uploads, and brittle financial edits. **Dental Clinic Portal** gives doctors and clinical assistants:

- **Instant Patient Lookup**: Registration number (`DN-YYYY-NNNN`), E.164 phone, and typo-tolerant trigram name search (`pg_trgm`).
- **Pinned Medical Alert Bar**: High-contrast severity badges (`HIGH`, `MEDIUM`, `LOW`) for allergies, bleeding disorders, and comorbidities visible across every patient tab.
- **Interactive 32-Tooth FDI Odontogram (`11–48`)**: Chairside SVG arch layout with 7 clinical statuses, append-only tooth event history, linked visits, and linked radiographs/photos.
- **Multi-Sitting Treatment Plans & Append-Only Ledger**: Integer-paise INR accounting, `Idempotency-Key` payment deduplication, and full-reversal auditability (never destructive updates).
- **Direct-to-Cloud Media Vault**: Browser-to-S3/R2/MinIO presigned `PUT` uploads with live progress, server-side magic-byte sniffing, 5-minute audited signed `GET` URLs, HTTP `Range` video scrubbing with expiry recovery, and side-by-side `PRE_OP` / `POST_OP` image comparison.
- **Role-Based Access Control & Immutable Audit Trail**: `DOCTOR` vs `ASSISTANT` permissions enforced in both UI and PostgreSQL Row-Level Security.

---

## System Architecture

```text
+-------------------+          HTTPS (SPA + /api/* rewrite)          +------------------------+
|                   | ---------------------------------------------> |     Vercel (SPA)       |
|   Clinic Browser  |                                                |  React + Vite + CSS    |
|  (Doctor / Asst)  | <--------------------------------------------- |  client/vercel.json    |
+-------------------+                                                +------------------------+
   |              ^                                                             |
   |              | 1. POST /media/uploads -> presigned PUT URL                 | /api/* proxy
   |              | 2. POST /media/:id/access-url -> 5m signed GET URL          v
   |              |                                                  +------------------------+
   | Direct XHR   | HTTP Range                                       |   Render (Node 20)     |
   | Presigned    | Streaming                                        |  Express API Server    |
   | PUT (no buf) | (<video> / <img>)                                |  render.yaml           |
   v              |                                                  +------------------------+
+-------------------+                                                           |
|  Cloudflare R2 /  | <--- CopyObject / HeadObject / 4KB Sniff -----------------+
|   Local MinIO     |                                                           |
| (Private Bucket)  |                                                           v
+-------------------+                                                +------------------------+
                                                                     |   Neon PostgreSQL 16   |
                                                                     |  dental_app (NOBYPASS) |
                                                                     |  RLS + Composite FKs   |
                                                                     +------------------------+
```

---

## Engineering Highlights

### 1. Multi-Tenant PostgreSQL Row-Level Security (RLS)
- **Defense in Depth**: The Express API connects exclusively as `dental_app` (`NOBYPASSRLS`). Every tenant-scoped transaction (`withTenant`) executes `SELECT set_config('app.clinic_id', $1, true)` and `set_config('app.user_role', $2, true)` locally to the transaction.
- **Composite Foreign Keys**: Child tables reference `(clinic_id, id)` on parent tables, preventing cross-tenant foreign-key references even at the schema level.
- **Leakproof-Safe Trigram Search**: `search_patients_by_name(text)` runs as `SECURITY DEFINER` with explicit `clinic_id = current_clinic_id()` filtering so `pg_trgm` GIN indexes remain fast without leaking cross-tenant tuples.

### 2. Zero-Buffer Direct-to-Cloud Media Vault
- **No Server Buffering**: Files (up to `200 MB` video, `15 MB` image) never pass through Node.js memory—crucial for 512 MB free-tier containers.
- **3-Step Verification Handshake**:
  1. `POST /api/v1/patients/:id/media/uploads` creates a `PENDING` record and returns a presigned `PUT` URL targeting `pending/{clinicId}/{mediaId}`.
  2. Browser uploads directly to S3/R2/MinIO via `XMLHttpRequest` (`withCredentials = false`, `xhr.upload.onprogress`).
  3. `POST /api/v1/media/:id/confirm` copies the object to `media/{clinicId}/{mediaId}`, verifies size/MIME via `HeadObject`, sniffs the first `4 KB` (`Range: bytes=0-4095`) for magic bytes (JPEG, PNG, WebP, MP4 excluding `qt  `, WebM), deletes `pending/`, and activates or rejects the record.
- **Audited Playback & Auto-Recovery**: Every `POST /api/v1/media/:id/access-url` writes a `MEDIA_PLAYBACK_URL` audit event and returns a 5-minute signed `GET` URL. The `<video>` player tracks `currentTime` and automatically refreshes an expired URL once on playback error.

### 3. Append-Only Financial Ledger & Immutable Audit Logs
- **Concurrency & Idempotency**: `payments` enforces per-plan balance serialization via `pg_advisory_xact_lock(hashtext(plan_id::text))` and deduplicates retries with `Idempotency-Key` (`UUID`). Corrections are recorded as negative reversal entries (`reverses_id`), never `UPDATE`/`DELETE`.
- **Immutable `audit_logs`**: Append-only triggers block `UPDATE` and `DELETE` even for `DOCTOR`; RLS policy `doctor_reads_audit` restricts reads to `DOCTOR` only, exposed via keyset-paginated `GET /api/v1/audit-logs?beforeId=...`.

### 4. Auth, CSRF & Hardening
- **Cookie Security**: `httpOnly`, `SameSite=Strict`, `Secure` (in production) JWT access (`10m`) + opaque rotating refresh tokens (`15m` idle / `8h` absolute) with refresh-family reuse detection.
- **CSRF & Headers**: Strict `Origin` allow-list on state-changing requests, `helmet` (`default-src 'none'; frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`), `Permissions-Policy`, and `express-rate-limit` (`10 req / 15m` on `/auth/login`, `300 req / 15m` on `/api/v1`).
- **Idle Session Timeout**: Client-side 15-minute inactivity monitor with a 60-second warning banner and automatic `POST /api/v1/auth/logout`.

---

## Published Benchmark Results (100,000 Patients)

Measured with `server/scripts/bench.js` (`EXPLAIN (ANALYZE, BUFFERS)`) against **100,000 patients**, **20,000 treatment plans**, **60,000 payments**, and **50,000 pending follow-ups** across 3 clinics, executed as `dental_app` (`NOBYPASSRLS`) with Row-Level Security active (warm cache):

| Query | Execution Time | Plan / Scan Used | Shared Buffers | Target (< 20 ms) |
| :--- | ---: | :--- | :--- | :---: |
| Exact `reg_no` lookup | 0.206 ms | `Limit -> Index Scan (patients_reg_no_key)` | hit=4, read=0 | PASS |
| Exact `phone_e164` lookup | 0.133 ms | `Limit -> Index Scan (patients_clinic_id_phone_e164_idx)` | hit=4, read=0 | PASS |
| Trigram name search (`Aarav`) | 0.845 ms | `Function Scan` | hit=29, read=0 | PASS |
| Odontogram `v_current_teeth` | 0.151 ms | `Subquery Scan -> Unique -> Sort` | hit=1, read=0 | PASS |
| Follow-ups overdue bucket (`LIMIT 101`) | 7.760 ms | `Limit -> Incremental Sort -> Nested Loop` | hit=2787, read=0 | PASS |

---

## Local Development Quickstart

### Prerequisites
- Node.js `>= 20`
- Docker & Docker Compose

### 1. Start PostgreSQL 16 + MinIO
```bash
docker compose up -d
```

### 2. Configure & Migrate Backend
```bash
cd server
cp .env.example .env
npm ci
npm run migrate
npm run seed
```

### 3. Configure & Run Frontend + Backend
```bash
# Terminal 1 (Backend on :4000)
cd server
npm start

# Terminal 2 (Frontend on :5173 with /api proxy)
cd client
npm ci
npm run dev
```
Open `http://localhost:5173` and sign in with `doctor@demo.test` or `assistant@demo.test` using the `SEED_PASSWORD` configured in `server/.env`.

### 4. Run Tests & 100k Benchmark
```bash
# Server integration & unit tests (21 suites, 133 tests)
cd server && npm test

# Client Vitest suite (10 files, 19 tests) & production build
cd client && npm test -- --run && npm run build

# 100k-row benchmark (use a dedicated throwaway DB, never dental_portal)
cd server && npm run bench -- --db-url postgresql://user:pass@127.0.0.1:5432/dental_bench
```

---

## $0 Free-Tier Deployment Guide

1. **Database (Neon)**:
   - Create a Neon Postgres 16 project.
   - Run `npm run migrate` and `npm run seed` from your local machine using `DATABASE_URL_OWNER` (Neon's owner connection string).
   - Create the non-owner `dental_app` role (`NOBYPASSRLS`) with `SELECT, INSERT, UPDATE, DELETE` grants and use its pooled connection string as `DATABASE_URL_APP` on Render.
2. **Object Storage (Cloudflare R2)**:
   - Create a private R2 bucket (e.g., `dental-media`).
   - Configure R2 CORS to allow `GET`, `PUT`, `HEAD` from your Vercel origin with `AllowedHeaders: ["*"]`.
   - Generate an S3 API token (`Object Read & Write`) and set `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `S3_FORCE_PATH_STYLE=false`.
3. **Backend API (Render)**:
   - Connect the repository using [render.yaml](render.yaml).
   - Fill in the `sync: false` secrets (`DATABASE_URL_APP`, `JWT_ACCESS_SECRET`, `ALLOWED_ORIGINS`, and `S3_*`).
4. **Frontend SPA (Vercel)**:
   - Import `client/` as the Root Directory on Vercel (Vite preset).
   - Update the `/api/:path*` destination in [client/vercel.json](client/vercel.json) to your live Render service URL (`https://<your-render-service>.onrender.com/api/:path*`).
