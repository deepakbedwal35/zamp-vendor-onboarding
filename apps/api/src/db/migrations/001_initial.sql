-- OnboardCheck schema (spec §15), PostgreSQL. Nothing is ever deleted: foreign keys RESTRICT so the audit trail stays complete.

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('merchant', 'reviewer', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE merchants (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL UNIQUE REFERENCES users (id) ON DELETE RESTRICT,
  legal_name    TEXT NOT NULL,
  trade_name    TEXT,
  entity_type   TEXT NOT NULL CHECK (entity_type IN ('sole_proprietor', 'partnership', 'company')),
  state         TEXT NOT NULL,
  pan_masked    TEXT NOT NULL,
  latest_run_id TEXT,
  activated_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per submission. 'running' covers both "waiting in the queue" and "being checked".
CREATE TABLE runs (
  id                  TEXT PRIMARY KEY,
  merchant_id         TEXT NOT NULL REFERENCES merchants (id) ON DELETE RESTRICT,
  run_number          INTEGER NOT NULL,
  status              TEXT NOT NULL CHECK (status IN ('running', 'APPROVED', 'PENDING', 'REJECTED', 'error')),
  risk                TEXT CHECK (risk IN ('LOW', 'MEDIUM', 'HIGH')),
  summary             TEXT,
  ai_assisted         BOOLEAN NOT NULL DEFAULT false,
  needs_confirmation  BOOLEAN NOT NULL DEFAULT false,
  has_fraud_signal    BOOLEAN NOT NULL DEFAULT false,
  action_items        JSONB NOT NULL DEFAULT '[]',
  confirmed_by        TEXT REFERENCES users (id) ON DELETE RESTRICT,
  confirmed_at        TIMESTAMPTZ,
  override_status     TEXT CHECK (override_status IN ('APPROVED', 'PENDING', 'REJECTED')),
  override_reason     TEXT,
  overridden_by       TEXT REFERENCES users (id) ON DELETE RESTRICT,
  submission_snapshot JSONB NOT NULL,
  started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at         TIMESTAMPTZ,
  UNIQUE (merchant_id, run_number)
);
CREATE INDEX runs_status_idx ON runs (status);
CREATE INDEX runs_started_at_idx ON runs (started_at DESC);

-- PDF bytes, stored once per distinct file (keyed by SHA-256), so every API and worker copy can read them.
-- SIMULATED object storage: in production, src/storage.ts would point at S3/GCS and nothing else would change.
CREATE TABLE document_files (
  sha256     TEXT PRIMARY KEY,
  content    BYTEA NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE documents (
  id                TEXT PRIMARY KEY,
  run_id            TEXT NOT NULL REFERENCES runs (id) ON DELETE RESTRICT,
  doc_type          TEXT NOT NULL CHECK (doc_type IN ('tax_certificate', 'bank_proof')),
  filename          TEXT NOT NULL,
  sha256            TEXT NOT NULL REFERENCES document_files (sha256) ON DELETE RESTRICT,
  size_bytes        INTEGER NOT NULL,
  is_scanned        BOOLEAN,
  hidden_text_found BOOLEAN,
  extracted         JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (run_id, doc_type)
);

CREATE TABLE run_steps (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL REFERENCES runs (id) ON DELETE RESTRICT,
  stage       TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('running', 'pass', 'warn', 'fail')),
  checks      JSONB NOT NULL DEFAULT '[]',
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  UNIQUE (run_id, seq)
);

CREATE TABLE messages (
  id                 TEXT PRIMARY KEY,
  run_id             TEXT NOT NULL UNIQUE REFERENCES runs (id) ON DELETE RESTRICT,
  subject_draft      TEXT NOT NULL,
  body_draft         TEXT NOT NULL,
  source             TEXT NOT NULL CHECK (source IN ('ai', 'template')),
  verified           BOOLEAN NOT NULL,
  verification_notes JSONB NOT NULL DEFAULT '[]',
  subject_sent       TEXT,
  body_sent          TEXT,
  status             TEXT NOT NULL CHECK (status IN ('draft', 'sent')),
  sent_by            TEXT REFERENCES users (id) ON DELETE RESTRICT,
  sent_at            TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every AI call, for the scorecard and audit. Document text is never stored here.
CREATE TABLE ai_calls (
  id             TEXT PRIMARY KEY,
  run_id         TEXT REFERENCES runs (id) ON DELETE RESTRICT,
  task           TEXT NOT NULL CHECK (task IN ('extract', 'judge', 'draft')),
  model          TEXT,
  prompt_version INTEGER,
  latency_ms     INTEGER,
  input_tokens   INTEGER,
  output_tokens  INTEGER,
  ok             BOOLEAN NOT NULL,
  error          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ai_calls_run_idx ON ai_calls (run_id);

CREATE TABLE audit_events (
  id            TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users (id) ON DELETE RESTRICT,
  action        TEXT NOT NULL,
  entity        TEXT NOT NULL,
  entity_id     TEXT,
  details       JSONB NOT NULL DEFAULT '{}',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX audit_events_entity_idx ON audit_events (entity, entity_id);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO settings (key, value) VALUES ('ai_enabled', 'true');
