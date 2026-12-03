PROJECT: Dental Clinic Patient Records & Video Portal

TECH STACK
Frontend: React (Vite) + clean modular vanilla CSS (no UI kits/templates; clinical look).
Backend: Node.js, Express, hand-written PostgreSQL via pg (no ORM).
Database: Neon Serverless Postgres (pg_trgm, Row-Level Security).
Media: private S3-compatible storage (Cloudflare R2 or Backblaze B2) via AWS SDK v3 (@aws-sdk/client-s3, @aws-sdk/s3-request-presigner).
Deploy ($0): Vercel (frontend), Render free (backend, 512 MB), Neon, R2/B2.
Testing/CI: Jest + Supertest, GitHub Actions.

CORE REQUIREMENTS
1. Patient lookup + medical profile: collision-free registration numbers (DN-2026-0001) from a PG sequence; sub-20 ms search by exact reg no, normalized E.164 phone (B-tree), or typo-tolerant name (pg_trgm GIN); pinned Medical Alert Bar (drug allergies, diabetes, hypertension, blood thinners, asthma, pregnancy, custom).
2. Interactive 32-tooth FDI odontogram (11-48), SVG, color-coded status (Healthy, Caries, Filled, RCT Ongoing, Crown/Bridge, Extracted, Implant); clicking a tooth shows its history and filters visits, X-rays, photos, videos.
3. Multi-sitting treatment plans (e.g. RCT sitting 1 -> sitting 2 -> crown) with per-visit notes, prescriptions/post-op, next sitting date, fees (estimate, paid per visit, pending balance); follow-up/recall queue.
4. Direct-to-cloud private video/photo/X-ray vault. HARD CONSTRAINT: never proxy or buffer uploads through Express. Presigned PUT upload with progress; confirm step; audited short-lived signed GET (5 min) supporting HTTP Range; zero public bucket; side-by-side before/after comparison.
5. Security: roles DOCTOR (full clinical), ASSISTANT (registration, lookup, scheduling, fees, media upload; cannot alter diagnoses or delete records), PATIENT (Phase 2 optional, Reg No + PIN/OTP only). JWT access/refresh in httpOnly cookies, rate limiting, strict validation, idle timeout, multi-clinic RLS via SET LOCAL, append-only audit_logs.
Standards: synthetic demo data only; testable boundaries (RBAC, RLS isolation, presigned URL generation, atomic reg numbers, fee integrity); clean modular monolith.

SECTION 0: DESIGN DECISIONS THAT PREVENT BUGS
1. Run the API as a role created via SQL (dental_app, NOBYPASSRLS). Neon's default owner is in neon_superuser and bypasses RLS. Migrations run as the owner.
2. pg_trgm operators are not leakproof, so RLS can stop the planner using the GIN index. Name search uses a tenant-filtered SECURITY DEFINER function.
3. FK checks bypass RLS, so child tables use composite FKs containing clinic_id.
4. Vercel rewrites /api/* to Render so auth cookies are same-origin. Media goes straight to R2.
5. R2 presigning needs requestChecksumCalculation: 'WHEN_REQUIRED' (and responseChecksumValidation: 'WHEN_REQUIRED') or presigned uploads are rejected.
6. "Under 20 ms" means DB execution time. A sleeping Render free service takes ~1 minute to wake.
7. Registration numbers use one global sequence: unique, may have gaps, do not reset yearly.

SECTION 1: FOLDER STRUCTURE
dental-portal/
  .github/workflows/ci.yml
  docker-compose.yml            (local Postgres + MinIO)
  server/
    package.json, .env.example
    migrations/001_init.sql
    scripts/                    migrate.js, seed.js (synthetic), bench.js
    src/
      app.js (express app, no listen), server.js
      config/env.js
      db/                       pool.js, withTenant.js
      storage/                  s3.js, presign.js, sniff.js
      middleware/               auth, rbac, validate, rateLimit, csrf, error
      modules/ (each: routes.js, service.js, queries.js, schema.js)
        auth/ patients/ alerts/ teeth/ plans/ visits/ payments/ followups/ media/ audit/
      utils/                    phone.js, money.js, errors.js
    tests/                      helpers/, integration/{rbac,rls,media,regno,fees,auth}.test.js
  client/
    vercel.json (/api rewrite, SPA fallback), vite.config.js (dev proxy)
    src/
      main.jsx, App.jsx, routes.jsx
      api/                      client.js, upload.js (XHR progress)
      auth/                     AuthProvider, RequireRole, useIdleTimeout
      features/                 patients/ alerts/ odontogram/ plans/ followups/ media/ audit/
      components/
      styles/                   tokens.css, base.css (CSS Modules beside components)

SECTION 2: 001_init.sql
(Before migrating, run once outside git: CREATE ROLE dental_app LOGIN PASSWORD '<secret>' NOBYPASSRLS; Migration owner must be able to bypass RLS. Needs PostgreSQL 15+.)

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gin;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE FUNCTION app_clinic_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.clinic_id', true), '')::uuid $$;
CREATE FUNCTION app_role() RETURNS text LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.role', true), '') $$;

CREATE DOMAIN fdi_tooth AS smallint
  CHECK (VALUE / 10 BETWEEN 1 AND 4 AND VALUE % 10 BETWEEN 1 AND 8);

CREATE TABLE clinics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics,
  email citext NOT NULL UNIQUE,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('DOCTOR','ASSISTANT')),
  password_hash text NOT NULL,
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, id)
);

CREATE TABLE refresh_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  user_id uuid NOT NULL,
  family_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  FOREIGN KEY (clinic_id, user_id) REFERENCES users (clinic_id, id)
);

CREATE SEQUENCE patient_reg_seq;

CREATE TABLE patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id() REFERENCES clinics,
  reg_no text NOT NULL UNIQUE,
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 120),
  dob date,
  sex text CHECK (sex IN ('F','M','OTHER')),
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  address text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, id),
  FOREIGN KEY (clinic_id, created_by) REFERENCES users (clinic_id, id)
);

CREATE TABLE medical_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('DRUG_ALLERGY','DIABETES','HYPERTENSION',
    'BLOOD_THINNER','ASTHMA','PREGNANCY','CUSTOM')),
  detail text,
  severity text NOT NULL DEFAULT 'HIGH' CHECK (severity IN ('LOW','MEDIUM','HIGH')),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (type NOT IN ('CUSTOM','DRUG_ALLERGY') OR detail IS NOT NULL),
  FOREIGN KEY (clinic_id, patient_id) REFERENCES patients (clinic_id, id),
  FOREIGN KEY (clinic_id, created_by) REFERENCES users (clinic_id, id)
);

CREATE TABLE treatment_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  title text NOT NULL,
  diagnosis text,
  estimate_paise bigint NOT NULL CHECK (estimate_paise >= 0),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMPLETED','CANCELLED')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, id),
  UNIQUE (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, patient_id) REFERENCES patients (clinic_id, id),
  FOREIGN KEY (clinic_id, created_by) REFERENCES users (clinic_id, id)
);

CREATE TABLE plan_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  plan_id uuid NOT NULL,
  seq int NOT NULL CHECK (seq > 0),
  title text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','DONE','SKIPPED')),
  UNIQUE (plan_id, seq),
  UNIQUE (clinic_id, plan_id, id),
  FOREIGN KEY (clinic_id, plan_id) REFERENCES treatment_plans (clinic_id, id)
);

CREATE TABLE visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  plan_id uuid,
  step_id uuid,
  visited_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  UNIQUE (clinic_id, patient_id, id),
  CHECK (step_id IS NULL OR plan_id IS NOT NULL),
  FOREIGN KEY (clinic_id, patient_id) REFERENCES patients (clinic_id, id),
  FOREIGN KEY (clinic_id, patient_id, plan_id)
    REFERENCES treatment_plans (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, plan_id, step_id) REFERENCES plan_steps (clinic_id, plan_id, id),
  FOREIGN KEY (clinic_id, created_by) REFERENCES users (clinic_id, id)
);

-- append-only versions; latest version wins
CREATE TABLE visit_notes (
  visit_id uuid NOT NULL,
  version int NOT NULL CHECK (version > 0),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  clinical_notes text,
  prescription text,
  post_op text,
  authored_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit_id, version),
  FOREIGN KEY (clinic_id, patient_id, visit_id) REFERENCES visits (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, authored_by) REFERENCES users (clinic_id, id)
);

CREATE TABLE visit_teeth (
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  visit_id uuid NOT NULL,
  tooth fdi_tooth NOT NULL,
  PRIMARY KEY (visit_id, tooth),
  FOREIGN KEY (clinic_id, patient_id, visit_id) REFERENCES visits (clinic_id, patient_id, id)
);

CREATE TABLE tooth_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  tooth fdi_tooth NOT NULL,
  status text NOT NULL CHECK (status IN ('HEALTHY','CARIES','FILLED','RCT_ONGOING',
    'CROWN_BRIDGE','EXTRACTED','IMPLANT')),
  visit_id uuid,
  note text,
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (clinic_id, patient_id) REFERENCES patients (clinic_id, id),
  FOREIGN KEY (clinic_id, patient_id, visit_id) REFERENCES visits (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, recorded_by) REFERENCES users (clinic_id, id)
);

CREATE TABLE follow_ups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  plan_id uuid,
  source_visit_id uuid,
  kind text NOT NULL CHECK (kind IN ('SITTING','RECALL','CHECKUP')),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','DONE','CANCELLED')),
  note text,
  created_by uuid NOT NULL,
  FOREIGN KEY (clinic_id, patient_id) REFERENCES patients (clinic_id, id),
  FOREIGN KEY (clinic_id, patient_id, plan_id)
    REFERENCES treatment_plans (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, patient_id, source_visit_id)
    REFERENCES visits (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, created_by) REFERENCES users (clinic_id, id)
);

-- append-only ledger; corrections are full reversals
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  visit_id uuid,
  amount_paise bigint NOT NULL,
  method text NOT NULL CHECK (method IN ('CASH','UPI','CARD','OTHER')),
  reverses_id uuid UNIQUE,
  idempotency_key uuid NOT NULL,
  received_by uuid NOT NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, idempotency_key),
  UNIQUE (clinic_id, plan_id, id),
  CHECK ((reverses_id IS NULL AND amount_paise > 0)
      OR (reverses_id IS NOT NULL AND amount_paise < 0)),
  FOREIGN KEY (clinic_id, patient_id, plan_id)
    REFERENCES treatment_plans (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, patient_id, visit_id) REFERENCES visits (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, plan_id, reverses_id) REFERENCES payments (clinic_id, plan_id, id),
  FOREIGN KEY (clinic_id, received_by) REFERENCES users (clinic_id, id)
);

CREATE TABLE media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  visit_id uuid,
  kind text NOT NULL CHECK (kind IN ('VIDEO','PHOTO','XRAY')),
  phase text NOT NULL DEFAULT 'OTHER' CHECK (phase IN ('PRE_OP','POST_OP','OTHER')),
  object_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN
    ('video/mp4','video/webm','image/jpeg','image/png','image/webp')),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 209715200),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','ACTIVE','REJECTED','DELETED')),
  shared_with_patient boolean NOT NULL DEFAULT false,
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  deleted_at timestamptz,
  UNIQUE (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, patient_id) REFERENCES patients (clinic_id, id),
  FOREIGN KEY (clinic_id, patient_id, visit_id) REFERENCES visits (clinic_id, patient_id, id),
  FOREIGN KEY (clinic_id, uploaded_by) REFERENCES users (clinic_id, id)
);

CREATE TABLE media_teeth (
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  patient_id uuid NOT NULL,
  media_id uuid NOT NULL,
  tooth fdi_tooth NOT NULL,
  PRIMARY KEY (media_id, tooth),
  FOREIGN KEY (clinic_id, patient_id, media_id) REFERENCES media (clinic_id, patient_id, id)
);

-- optional patient portal
CREATE TABLE patient_pins (
  patient_id uuid PRIMARY KEY,
  clinic_id uuid NOT NULL DEFAULT app_clinic_id(),
  pin_hash text NOT NULL,
  failed_attempts int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  FOREIGN KEY (clinic_id, patient_id) REFERENCES patients (clinic_id, id)
);

CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clinic_id uuid NOT NULL DEFAULT app_clinic_id() REFERENCES clinics,
  actor_id uuid,
  actor_role text,
  patient_id uuid,
  action text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  ip inet,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- indexes (reg_no already indexed by UNIQUE)
CREATE INDEX ON patients (clinic_id, phone_e164);
CREATE INDEX ON patients USING gin (clinic_id, full_name gin_trgm_ops);
CREATE INDEX ON medical_alerts (clinic_id, patient_id) WHERE is_active;
CREATE INDEX ON treatment_plans (clinic_id, patient_id);
CREATE INDEX ON visits (clinic_id, patient_id, visited_at DESC);
CREATE INDEX ON visit_teeth (clinic_id, patient_id, tooth);
CREATE INDEX ON tooth_events (clinic_id, patient_id, tooth, id DESC);
CREATE INDEX ON follow_ups (clinic_id, due_date) WHERE status = 'PENDING';
CREATE INDEX ON payments (clinic_id, plan_id);
CREATE INDEX ON media (clinic_id, patient_id) WHERE status = 'ACTIVE';
CREATE INDEX ON media_teeth (clinic_id, patient_id, tooth);
CREATE INDEX ON audit_logs (clinic_id, patient_id, created_at DESC);
CREATE INDEX ON refresh_sessions (family_id);

CREATE VIEW v_current_teeth WITH (security_invoker = true) AS
SELECT DISTINCT ON (clinic_id, patient_id, tooth) *
FROM tooth_events ORDER BY clinic_id, patient_id, tooth, id DESC;

CREATE VIEW v_plan_balances WITH (security_invoker = true) AS
SELECT t.clinic_id, t.patient_id, t.id AS plan_id, t.estimate_paise,
       COALESCE(SUM(p.amount_paise), 0)::bigint AS paid_paise,
       (t.estimate_paise - COALESCE(SUM(p.amount_paise), 0))::bigint AS balance_paise
FROM treatment_plans t
LEFT JOIN payments p ON p.clinic_id = t.clinic_id AND p.plan_id = t.id
GROUP BY t.id;

-- registration number: assigned by DB, immutable
CREATE FUNCTION patients_reg_no() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    n := nextval('patient_reg_seq')::text;
    NEW.reg_no := 'DN-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY')
      || '-' || lpad(n, greatest(4, length(n)), '0');
  ELSIF NEW.reg_no <> OLD.reg_no THEN
    RAISE EXCEPTION 'reg_no is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_reg_no BEFORE INSERT OR UPDATE ON patients
FOR EACH ROW EXECUTE FUNCTION patients_reg_no();

-- fee integrity (assumes READ COMMITTED). Advisory lock, because SELECT FOR UPDATE
-- would be blocked for ASSISTANT by the doctor-only update policy.
CREATE FUNCTION check_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE est bigint; paid bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.plan_id::text, 0));
  SELECT estimate_paise INTO est FROM treatment_plans WHERE id = NEW.plan_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'plan not found'; END IF;
  IF NEW.reverses_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM payments WHERE id = NEW.reverses_id AND plan_id = NEW.plan_id
         AND reverses_id IS NULL AND amount_paise = -NEW.amount_paise) THEN
    RAISE EXCEPTION 'invalid reversal' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(SUM(amount_paise), 0) INTO paid FROM payments WHERE plan_id = NEW.plan_id;
  IF paid + NEW.amount_paise NOT BETWEEN 0 AND est THEN
    RAISE EXCEPTION 'payment outside plan balance' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_payment BEFORE INSERT ON payments
FOR EACH ROW EXECUTE FUNCTION check_payment();

CREATE FUNCTION check_estimate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.id::text, 0));
  IF NEW.estimate_paise < (SELECT COALESCE(SUM(amount_paise), 0)
                           FROM payments WHERE plan_id = NEW.id) THEN
    RAISE EXCEPTION 'estimate below amount paid' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_estimate BEFORE UPDATE OF estimate_paise ON treatment_plans
FOR EACH ROW EXECUTE FUNCTION check_estimate();

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER trg_audit_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

-- definer functions: pre-login lookups and indexed name search
CREATE FUNCTION auth_find_user(p_email citext) RETURNS SETOF users
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT * FROM users WHERE email = p_email $$;

CREATE FUNCTION auth_find_session(p_hash bytea) RETURNS SETOF refresh_sessions
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT * FROM refresh_sessions WHERE token_hash = p_hash $$;

CREATE FUNCTION search_patients_by_name(q text) RETURNS SETOF patients
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT * FROM patients
   WHERE clinic_id = app_clinic_id() AND full_name %> q
   ORDER BY word_similarity(q, full_name) DESC, full_name LIMIT 20 $$;

-- row-level security
ALTER TABLE clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinics FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON clinics USING (id = app_clinic_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','refresh_sessions','patients','medical_alerts',
    'treatment_plans','plan_steps','visits','visit_notes','visit_teeth','tooth_events',
    'follow_ups','payments','media','media_teeth','patient_pins','audit_logs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant ON %I USING (clinic_id = app_clinic_id())
                    WITH CHECK (clinic_id = app_clinic_id())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['medical_alerts','treatment_plans','plan_steps',
    'visit_notes','tooth_events'] LOOP
    EXECUTE format('CREATE POLICY doctor_ins ON %I AS RESTRICTIVE FOR INSERT
                    WITH CHECK (app_role() = ''DOCTOR'')', t);
    EXECUTE format('CREATE POLICY doctor_upd ON %I AS RESTRICTIVE FOR UPDATE
                    USING (app_role() = ''DOCTOR'') WITH CHECK (app_role() = ''DOCTOR'')', t);
  END LOOP;
END $$;

CREATE POLICY doctor_reversal ON payments AS RESTRICTIVE FOR INSERT
  WITH CHECK (reverses_id IS NULL OR app_role() = 'DOCTOR');
CREATE POLICY doctor_delete_media ON media AS RESTRICTIVE FOR UPDATE
  USING (status <> 'DELETED' OR app_role() = 'DOCTOR')
  WITH CHECK (status <> 'DELETED' OR app_role() = 'DOCTOR');
CREATE POLICY doctor_reads_audit ON audit_logs AS RESTRICTIVE FOR SELECT
  USING (app_role() = 'DOCTOR');

-- least privilege
GRANT USAGE ON SCHEMA public TO dental_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO dental_app;
GRANT INSERT ON refresh_sessions, patients, medical_alerts, treatment_plans, plan_steps,
  visits, visit_notes, visit_teeth, tooth_events, follow_ups, payments, media,
  media_teeth, patient_pins, audit_logs TO dental_app;
GRANT UPDATE ON refresh_sessions, patients, medical_alerts, treatment_plans, plan_steps,
  visits, follow_ups, media, patient_pins TO dental_app;
GRANT UPDATE (password_hash, failed_logins, locked_until, is_active) ON users TO dental_app;
GRANT DELETE ON visit_teeth, media_teeth TO dental_app;
GRANT USAGE ON SEQUENCE patient_reg_seq TO dental_app;

REVOKE ALL ON FUNCTION auth_find_user(citext), auth_find_session(bytea),
  search_patients_by_name(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user(citext), auth_find_session(bytea),
  search_patients_by_name(text) TO dental_app;

COMMIT;

Per-request pattern (for later steps): BEGIN; SELECT set_config('app.clinic_id',$1,true), set_config('app.role',$2,true); ... COMMIT; (set_config with true = SET LOCAL, parameterizable). For name search also set pg_trgm.word_similarity_threshold to 0.4 the same way, then tune.

SECTION 3: REST API CONTRACT (for later phases; do not implement now)
Base /api/v1. D = Doctor, A = Assistant. Errors: {error:{code,message,details}}. Codes: 400 validation, 401, 403, 404 (also other-tenant IDs), 409 conflict, 422 business rule, 429.

AUTH
POST /auth/login (public; rate limited) | POST /auth/refresh (cookie; rotates; reuse revokes whole family) | POST /auth/logout D,A | GET /auth/me D,A
PATIENTS
POST /patients D,A (returns regNo) | GET /patients?regNo= or phone= or name= D,A (exactly one key; audited) | GET /patients/:id D,A (profile + active alerts; audited) | PATCH /patients/:id D,A (demographics only) | POST /patients/:id/alerts D | PATCH /alerts/:id D
ODONTOGRAM
GET /patients/:id/teeth D,A | GET /patients/:id/teeth/:fdi D,A | POST /patients/:id/teeth/:fdi/events D {status,note,visitId}
PLANS, VISITS, FEES
GET /patients/:id/plans D,A (with balances) | POST /patients/:id/plans D {title,diagnosis,estimatePaise,steps[]} | PATCH /plans/:id D | PATCH /plan-steps/:id D | GET /patients/:id/visits?tooth= D,A | POST /patients/:id/visits D,A | POST /visits/:id/notes D (new version) | POST /plans/:id/payments D,A (header Idempotency-Key) | POST /payments/:id/reversal D {reason}
FOLLOW-UPS
GET /follow-ups?bucket=overdue|today|upcoming D,A | POST /patients/:id/follow-ups D,A | PATCH /follow-ups/:id D,A
MEDIA
POST /patients/:id/media/uploads D,A | POST /media/:id/confirm D,A | GET /patients/:id/media?tooth=&kind=&phase= D,A (metadata only) | POST /media/:id/access-url D,A (audited signed GET) | PATCH /media/:id D | DELETE /media/:id D (soft delete)
AUDIT/OPS
GET /audit-logs?patientId=&from=&to= D (cursor pagination) | GET /health (public, no DB call)
Comparison view = two access-url calls.

UPLOAD HANDSHAKE
1. POST /patients/:id/media/uploads {kind,mimeType,sizeBytes,phase,visitId,teeth[]}. Server: RBAC, MIME allow-list matching kind, size cap (video 200 MB, image 15 MB), insert PENDING row, audit. Returns 201 {mediaId, uploadUrl, method:"PUT", headers:{Content-Type}, expiresIn:600}.
2. Browser PUTs file directly to R2 via XMLHttpRequest (upload.onprogress). Signed: key pending/{clinicId}/{mediaId}, Content-Type, Content-Length (use signableHeaders so Content-Type is enforced).
3. POST /media/:id/confirm. Server: CopyObject pending -> media/{clinicId}/{mediaId}; HeadObject on copy (size, type); ranged GET of first 4 KB to check magic bytes; mark ACTIVE or REJECTED (delete object); delete pending; audit. 200 {id,status:"ACTIVE"} (idempotent); 409 UPLOAD_NOT_FOUND; 422 UPLOAD_MISMATCH.
Rationale: presigned URLs are reusable until expiry; copying to a key the client never receives prevents overwriting confirmed records. Add 1-day lifecycle rule on pending/. R2 CORS: app origins, methods PUT/GET/HEAD, header Content-Type, expose ETag.

PLAYBACK HANDSHAKE
1. POST /media/:id/access-url. 2. Server: RBAC + RLS, status ACTIVE, insert audit row, COMMIT, then sign GET (300 s). 3. 200 {url, expiresAt}. 4. <video src=url>; browser sends Range requests directly to R2. 5. On expiry error fetch a new URL, restore currentTime, resume. Export MP4 with fast-start; iPhone HEVC/MOV excluded.

AUTH RULES
Access JWT 10 min; opaque refresh token (hashed in DB), 8 h absolute, 15 min idle; client refreshes only while user is active. Cookies HttpOnly; Secure; SameSite=Strict. Origin check on writes. Configure trust proxy and verify logged IP cannot be spoofed.

SECTION 4: ROADMAP
RLS, audit table and tests begin in Phase 1 (retrofitting is expensive); Phase 3 completes and attacks them.
Phase 1 MVP: repo, Docker, migration, CI, auth with two roles, withTenant, registration, three-way search, alert bar, plans, visits, payments, follow-up queue. Exit: register -> find -> plan -> pay -> follow-up works; regno concurrency and balance tests pass; skeleton deployed.
Phase 2 Odontogram + media vault: SVG chart, tooth history/filters, presigned upload/confirm, signed playback, soft delete, side-by-side comparison. Exit: 150 MB video uploads and scrubs while Render memory stays flat; bad type/size rejected.
Phase 3 Security/RLS/audit: refresh rotation, idle timeout, lockout, rate limits, CSRF, headers/CSP, audit coverage and viewer. Exit: two-clinic tests show zero leakage under dental_app; every Assistant-forbidden action fails; audit rows immutable to the app.
Phase 4 Tests/benchmarks/deploy: full Jest/Supertest matrix on real Postgres, EXPLAIN (ANALYZE, BUFFERS) with 100k synthetic patients (p95 DB time < 20 ms), co-located Render/Neon regions, backup/restore drill, README with diagram and demo. Exit: green CI, published benchmarks, live demo.
Later: patient portal (Reg No + clinic-issued PIN) needs its own patient-scoped RLS policies before launch.
Real patient data: keep everything synthetic until consent, India DPDP obligations, backups and free-tier reliability are reviewed.

OPEN ASSUMPTIONS (do not change; I will confirm with the dentist): only doctors edit medical alerts and fee estimates; payments cannot exceed estimate; no primary teeth (51-85); 200 MB per video cap.

## Decisions log
1. Password hashing: Node built-in `crypto.scrypt` (`N=32768`, `r=8`, `p=1`, keylen 64, 16-byte random salt, maxmem 64 MiB). Stored format: `scrypt$N$r$p$<saltB64>$<hashB64>`. Verify parses the params from the string (reject `N` above `131072`), uses `crypto.timingSafeEqual`. No native dependency.
2. `POST /api/v1/auth/logout` works WITHOUT a valid access token (idempotent, always clears cookies, returns `204`). Deviation from the contract table, approved.
3. A deactivated user keeps access up to the 10-minute access-token TTL; refresh checks `is_active`. Accepted tradeoff.
4. Rate limiting (`express-rate-limit`), CSP tuning, and the client-side idle timer are Phase 3, not now.
5. No schema changes. Do NOT create `002` and do not modify `001_init.sql`.
6. Phone normalization is hand-written (no library). Default country code from env `DEFAULT_COUNTRY_CODE` (default `91`). Phone numbers are NOT unique; phone search returns a list.
7. Every patient view, search, create, and update is audited IN THE SAME TRANSACTION as the read or write. If the audit insert fails, the whole request fails (no unaudited access).
8. Audit metadata must never contain searched names, phone numbers, or other PII values. Search audits record only `{by: 'regNo'|'phone'|'name', resultCount}`. Update audits record only the list of changed field names.
9. Request schemas are `.strict()`: unknown keys (`regNo`, `clinicId`, `createdBy`, etc.) are rejected with `400`.
10. Money is integer paise end to end. API field names `estimatePaise`, `paidPaise`, `balancePaise` (JSON numbers). Input must be an integer `0..1000000000` (reject floats, strings, negatives). `pg` returns `bigint` as strings: convert with `parsePaise` in `utils/money.js` that throws if the value exceeds `Number.MAX_SAFE_INTEGER`.
11. Extension beyond the contract table: `POST /api/v1/plans/:id/steps` (`DOCTOR`) to add a sitting to an existing plan.
12. Adding a step and adding a note lock the parent row (`SELECT ... FOR UPDATE` on `treatment_plans` / `visits`, inside the same transaction) before computing the next `seq` / `version`, so concurrent requests both succeed with distinct numbers.
13. Plan and visit listings are audited as views (`PLANS_VIEW`, `VISITS_VIEW`) in the same transaction as the read, with no PII or note text in audit metadata.
14. The per-visit "next sitting date" lives in `follow_ups` and is implemented in Step 6.
15. OPEN ITEM: name-search performance must be re-benchmarked with realistic data; the result is recorded under "Open items".

## Open items
- **Name-search benchmark (100,000 synthetic patients, 93,333 distinct names across 3 clinics, `pg_trgm.word_similarity_threshold = 0.4`, typo query `'Viahv Sharma'`)**:
  - `reg_no` lookup: `Index Scan using patients_reg_no_key` — `0.037 ms` (4 shared buffers).
  - `clinic_id + phone_e164` lookup: `Index Scan using patients_clinic_id_phone_e164_idx` — `0.056 ms` (4 shared buffers).
  - `search_patients_by_name` body (default planner, `btree_gin` `patients_clinic_id_full_name_idx`): `Bitmap Index Scan` — `4.647 ms` (324 shared buffers).
  - `search_patients_by_name` body (`enable_seqscan = off`, `btree_gin`): `Bitmap Index Scan` — `5.346 ms` (321 shared buffers).
  - `search_patients_by_name` body (with throwaway plain `gin (full_name gin_trgm_ops)`): `Bitmap Index Scan` — `2.682 ms` (128 shared buffers).
  - **Recommendation**: Keep the existing `btree_gin` index in `001_init.sql` (no `002` migration needed); it already uses `Bitmap Index Scan` at `< 5 ms`, well under the 20 ms target.
16. Payment idempotency: the `BEFORE INSERT` trigger `check_payment` fires before `ON CONFLICT` is evaluated, so a replay of an already-recorded payment could be rejected by the trigger ("outside plan balance") instead of being recognised as a replay. The service looks up `Idempotency-Key` first, and after any `23505` or `23514` error on insert it re-looks-up the key in a new transaction before deciding to return the mapped error.
17. Reversal reason is a fixed enum `reasonCode` (`DATA_ENTRY_ERROR`, `DUPLICATE`, `REFUND`, `OTHER`), stored only in audit metadata (no free-text reason, no schema column).
18. Extension beyond the contract table: `GET /api/v1/plans/:id/payments` (ledger read), `DOCTOR` and `ASSISTANT`.
19. Application rule: payments are rejected (`422`) on plans with status `CANCELLED`. `COMPLETED` plans may still receive payments to settle a balance.
20. Follow-up "today" is clinic-local: env `CLINIC_TIMEZONE` (default `Asia/Kolkata`, validated at startup with `Intl.DateTimeFormat`), computed in SQL as `(now() AT TIME ZONE $tz)::date`. Buckets: `overdue` (`due_date < today`), `today` (`due_date = today`), `upcoming` (`today < due_date <= today + days`, default 14, max 90). Only `PENDING` follow-ups are listed; `DONE` and `CANCELLED` are terminal.
21. `POST /api/v1/patients/:id/visits` gains optional `nextSittingDate` (and `nextSittingNote`): atomically creates a `SITTING` follow-up (`requires planId`, `source_visit_id = the new visit`). The visit response no longer includes `createdAt` (the table has no such column; `visitedAt` remains).
22. Error codes added: `IDEMPOTENCY_KEY_REUSED` (`409`), `ALREADY_REVERSED` (`409`).
- **Payments & follow-ups benchmark (20,000 patients, 20,000 plans, 60,000 payments, 50,000 `PENDING` follow-ups across 2 clinics)**:
  | Query | Plan / Index Used | Execution Time | Shared Buffers |
  | :--- | :--- | :--- | :--- |
  | Overdue bucket (`LIMIT 101`) | `Index Scan` on `follow_ups_clinic_id_due_date_idx` + `Incremental Sort` | `3.852 ms` | 830 |
  | Upcoming bucket (`14d, LIMIT 101`) | `Index Scan` on `follow_ups_clinic_id_due_date_idx` + `Incremental Sort` | `2.576 ms` | 830 |
  | `v_plan_balances` (single plan) | `Index Scan` on `treatment_plans_clinic_id_id_key` + `payments_clinic_id_plan_id_idx` | `0.213 ms` | 9 |
  | `check_payment` `SUM` (`WHERE plan_id = $1`) | `Index Scan` on `payments_clinic_id_plan_id_idx` (trailing column scan) | `7.604 ms` | 261 |
23. CI uses only first-party actions (`actions/checkout`, `actions/setup-node`) pinned to major versions; Dependabot keeps them current.
24. CI credentials are throwaway dummy values committed in the workflow (NOT GitHub secrets): they only protect an ephemeral service container and must never be reused elsewhere.
25. The suite runs in two time zones, `UTC` and `Asia/Kolkata`, to catch Date/timezone bugs (the class of the Step 4 `dob` bug).
26. Migration idempotency is verified in CI by running `npm run migrate` twice on a fresh database.
27. `npm audit` runs as a separate informational job (non-blocking) until Phase 4.

## CI
- Workflow: [.github/workflows/ci.yml](file:///C:/project/Dental/.github/workflows/ci.yml) triggers on `push` to `main` and `pull_request` with `permissions: contents: read` and ref-based concurrency cancellation.
- The `server` job runs against an ephemeral `postgres:16-alpine` service container in a 2-timezone matrix (`UTC`, `Asia/Kolkata`): `npm ci`, creates the `dental_app` (`NOBYPASSRLS`) role, runs `npm run migrate` twice (idempotency check), and executes `npm test -- --ci`.
- The `audit` job runs `npm audit --omit=dev --audit-level=high` (`continue-on-error: true`).
- Dependabot ([.github/dependabot.yml](file:///C:/project/Dental/.github/dependabot.yml)) checks `/server` npm dependencies and `/` GitHub Actions weekly.
- **Post-push reminder**: After the first push to GitHub, enable branch protection on `main` requiring both `server tests (TZ UTC)` and `server tests (TZ Asia/Kolkata)` checks to pass.
28. Frontend uses Vite + React (ESM) with React Router and zero UI kits or CSS frameworks. All styling uses modular vanilla CSS (`tokens.css`, `base.css`, plus `*.module.css` co-located with components) with a calm clinical aesthetic (crisp off-white/slate surfaces, high-contrast medical teal/blue primary, semantic alert badges for `HIGH`/`MEDIUM`/`LOW` severity).
29. API client (`client/src/api/client.js`) attaches `credentials: 'include'`, sets `Content-Type: application/json` when a JSON body is sent, and handles `401` responses via a single-flight `POST /api/v1/auth/refresh` mutex (concurrent `401`s share one refresh promise; if refresh succeeds, retry the original request once; if refresh fails, clear auth state and redirect to `/login`). Never retry `/auth/login`, `/auth/refresh`, or `/auth/logout` on `401`.
30. Client-side idle session timeout (`useIdleTimeout`, 15 minutes default matching `REFRESH_IDLE_SECONDS`): listens to `mousemove`, `keydown`, `pointerdown`, `scroll`, `visibilitychange` (throttled), shows a subtle warning banner 60 seconds before expiry, and automatically calls `POST /api/v1/auth/logout` when idle limit expires.
31. Clinical money formatting: `client/src/utils/format.js` formats integer paise as INR (`₹1,500.00` via `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`) and converts rupee string inputs to integer paise without floating-point drift (parse decimal string up to 2 fractional digits -> integer paise). Dates (`dob`, `dueDate`) are rendered as literal `YYYY-MM-DD` or formatted from split year/month/day parts—never via `new Date(yyyyMmDd)` which shifts UTC midnight across timezones.
32. Role-aware clinical UI: `ASSISTANT` users see read-only views for alerts, plans, notes, and ledger reversals (doctor-only create/edit/reverse controls are hidden when `user.role !== 'DOCTOR'`), while registration, demographic edits, visit creation, payment recording, and follow-up management remain available to both roles.
33. Payment submission generates a `crypto.randomUUID()` `Idempotency-Key` per form submission attempt (preserved if the user retries a failed network request, regenerated after a successful submit) to prevent duplicate charges on double-click.
34. Media size caps enforced at upload-slot creation AND verified via `HeadObject` on confirm: `VIDEO` max 200 MB (`209715200` bytes), `PHOTO` and `XRAY` max 15 MB (`15728640` bytes). Allowed MIME types: `VIDEO` -> `video/mp4`, `video/webm`; `PHOTO` and `XRAY` -> `image/jpeg`, `image/png`, `image/webp`.
35. Magic-byte verification (`server/src/storage/sniff.js`) inspects the first 4 KB (`Range: bytes=0-4095`) of the copied object in `media/{clinicId}/{mediaId}` during `POST /api/v1/media/:id/confirm` (`image/jpeg`, `image/png`, `image/webp`, `video/mp4` rejecting `qt  ` brand, `video/webm`). Any mismatch marks the DB row `REJECTED`, deletes the S3 object, audits `MEDIA_REJECTED`, and returns `422 UPLOAD_MISMATCH`.
36. S3 client (`server/src/storage/s3.js`) configures `requestChecksumCalculation: 'WHEN_REQUIRED'` and `responseChecksumValidation: 'WHEN_REQUIRED'` for Cloudflare R2 compatibility, and reads `S3_FORCE_PATH_STYLE` (default `true` for local MinIO, `false` for R2).
37. Anatomical FDI Odontogram arch layout: upper arch renders quadrants 1 (`18..11`) left-to-right followed by quadrant 2 (`21..28`); lower arch renders quadrant 4 (`48..41`) left-to-right followed by quadrant 3 (`31..38`), matching standard chairside charting orientation (patient's right on the viewer's left). Each tooth is an accessible `<button>` / interactive SVG element (`aria-label="Tooth 36: Caries"`, keyboard-focusable) with distinct color + status legend.
38. Direct cloud upload helper (`client/src/api/upload.js`): uses `XMLHttpRequest` (`xhr.upload.onprogress`) with `withCredentials = false` directly to the presigned PUT URL, setting only `Content-Type` (never `Content-Length`, which browsers forbid setting manually in XHR). Supports `AbortSignal` cancellation.
39. Signed media playback & comparison: thumbnails/previews in the Media Vault fetch short-lived signed URLs on demand (`POST /api/v1/media/:id/access-url`) rather than storing URLs in list metadata. The video player tracks `currentTime` and, on `onError` after expiry, requests a fresh signed URL once, restores `currentTime`, and resumes playback.
40. Rate limiting (`server/src/middleware/rateLimit.js`): uses `express-rate-limit` (in-memory store, appropriate for a single Render free-tier instance) with two limiters: `loginLimiter` (10 requests per 15 minutes per IP on `POST /api/v1/auth/login`) and `apiLimiter` (300 requests per 15 minutes per IP on `/api/v1`). Both return the standard `{ error: { code: 'RATE_LIMITED', message } }` 429 JSON shape and are bypassed when `NODE_ENV === 'test'` unless `ENABLE_RATE_LIMIT_IN_TEST=true` is set for rate-limit tests.
41. Strict API security headers: `helmet` configured with `contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }`, `referrerPolicy: { policy: 'no-referrer' }`, and `X-Content-Type-Options: nosniff`.
42. Audit Log pagination (`GET /api/v1/audit-logs`): uses keyset/cursor pagination on `(created_at, id)` (`beforeId` bigint cursor) ordered `id DESC`, capped at `limit <= 100` (default 50), restricted to `DOCTOR` both in middleware (`requireRole('DOCTOR')`) and at the database level via the existing `doctor_reads_audit` RLS policy.
43. Render deployment blueprint (`render.yaml` at repo root): declares the Node 20 web service (`rootDir: server`, `buildCommand: npm ci`, `startCommand: npm start`, `healthCheckPath: /api/v1/health`) with `NODE_ENV=production`, `TRUST_PROXY=1`, `PG_SSL=true`, `S3_FORCE_PATH_STYLE=false`, and `sync: false` placeholders for secrets (`DATABASE_URL_APP`, `JWT_ACCESS_SECRET`, `ALLOWED_ORIGINS`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`). Note: migrations (`npm run migrate`) and seeding (`npm run seed`) run manually from a developer machine against `DATABASE_URL_OWNER` so the runtime Render service never holds owner/superuser DB privileges.
44. `client/vercel.json`: ensures `/api/:path*` rewrites cleanly to the Render backend URL (using a clear placeholder `https://dental-portal-api.onrender.com/api/:path*` documented in `README.md`) while keeping SPA fallback `/(.*)` -> `/index.html` intact.
