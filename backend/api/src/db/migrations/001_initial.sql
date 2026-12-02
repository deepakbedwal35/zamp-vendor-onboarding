-- InvoiceCheck schema, PostgreSQL. Nothing is ever deleted: foreign keys RESTRICT so
-- the audit trail of what was decided, and on what evidence, stays complete.

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('vendor', 'reviewer', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The approved-vendor master. A vendor may or may not have a login of their own.
CREATE TABLE vendors (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT UNIQUE REFERENCES users (id) ON DELETE RESTRICT,
  name                TEXT NOT NULL,
  -- Other names the same business trades under, so a legitimate variant does not
  -- need an AI judgment every time.
  also_known_as       JSONB NOT NULL DEFAULT '[]',
  tax_id              TEXT,
  approved            BOOLEAN NOT NULL DEFAULT true,
  -- Only the last four digits are held: enough to compare against an invoice,
  -- not enough to be worth stealing.
  bank_account_last4  TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX vendors_name_idx ON vendors (lower(name));

-- The procurement system's purchase orders.
CREATE TABLE purchase_orders (
  id             TEXT PRIMARY KEY,
  po_number      TEXT NOT NULL,
  vendor_id      TEXT NOT NULL REFERENCES vendors (id) ON DELETE RESTRICT,
  currency       TEXT NOT NULL CHECK (currency IN ('INR', 'USD')),
  -- Money is stored as integer minor units (paise, cents). No rule ever does
  -- floating-point arithmetic on an amount.
  amount_minor   BIGINT NOT NULL CHECK (amount_minor > 0),
  -- Maintained in the same transaction as the po_draws row that caused it.
  invoiced_minor BIGINT NOT NULL DEFAULT 0 CHECK (invoiced_minor >= 0),
  status         TEXT NOT NULL CHECK (status IN ('open', 'closed', 'cancelled')),
  issued_at      DATE NOT NULL,
  -- Whether this PO may legitimately be invoiced across several invoices.
  allow_partial  BOOLEAN NOT NULL DEFAULT false,
  description    TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (po_number)
);
CREATE INDEX purchase_orders_vendor_idx ON purchase_orders (vendor_id, status);

-- PDF bytes, stored once per distinct file (keyed by SHA-256), so every API and
-- worker copy can read them, and so a byte-identical resend is detectable.
-- SIMULATED object storage: in production storage.js would point at S3/GCS and
-- nothing else would change.
CREATE TABLE document_files (
  sha256     TEXT PRIMARY KEY,
  content    BYTEA NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per invoice received. The extracted reading is kept verbatim so a past
-- decision can be replayed against today's rules without re-reading the PDF.
CREATE TABLE invoices (
  id                TEXT PRIMARY KEY,
  submitted_by      TEXT REFERENCES users (id) ON DELETE RESTRICT,
  vendor_id         TEXT REFERENCES vendors (id) ON DELETE RESTRICT,
  filename          TEXT NOT NULL,
  sha256            TEXT NOT NULL REFERENCES document_files (sha256) ON DELETE RESTRICT,
  size_bytes        INTEGER NOT NULL,
  is_scanned        BOOLEAN,
  hidden_text_found BOOLEAN NOT NULL DEFAULT false,
  -- { invoice, fieldMeta }: the normalised reading plus per-field confidence and provenance.
  extracted         JSONB,
  -- Denormalised from `extracted` for listing, searching and duplicate lookups.
  invoice_number    TEXT,
  invoice_date      DATE,
  total_minor       BIGINT,
  currency          TEXT CHECK (currency IN ('INR', 'USD')),
  latest_run_id     TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX invoices_vendor_idx ON invoices (vendor_id, created_at DESC);
CREATE INDEX invoices_number_idx ON invoices (vendor_id, invoice_number);
CREATE INDEX invoices_sha_idx ON invoices (sha256);

-- One row per processing attempt. Re-running an invoice adds a run rather than
-- replacing one, which is what makes replay and decision diffing possible.
CREATE TABLE runs (
  id                 TEXT PRIMARY KEY,
  invoice_id         TEXT NOT NULL REFERENCES invoices (id) ON DELETE RESTRICT,
  run_number         INTEGER NOT NULL,
  -- 'running' covers both "waiting in the queue" and "being checked".
  status             TEXT NOT NULL CHECK (status IN ('running', 'APPROVED', 'HOLD', 'REJECTED', 'error')),
  risk               TEXT CHECK (risk IN ('LOW', 'MEDIUM', 'HIGH')),
  summary            TEXT,
  ai_assisted        BOOLEAN NOT NULL DEFAULT false,
  needs_confirmation BOOLEAN NOT NULL DEFAULT false,
  has_fraud_signal   BOOLEAN NOT NULL DEFAULT false,
  -- The document carried text aimed at the extraction model, not at a reader.
  quarantined        BOOLEAN NOT NULL DEFAULT false,
  action_items       JSONB NOT NULL DEFAULT '[]',
  -- "What would have to change for this to pass", computed by the rules.
  counterfactuals    JSONB NOT NULL DEFAULT '[]',
  matched_po_id      TEXT REFERENCES purchase_orders (id) ON DELETE RESTRICT,
  match_basis        TEXT CHECK (match_basis IN ('po_reference', 'vendor_and_amount', 'ambiguous', 'none')),
  -- Which version of the rules produced this decision, so a replay diff is meaningful.
  rules_version      TEXT,
  confirmed_by       TEXT REFERENCES users (id) ON DELETE RESTRICT,
  confirmed_at       TIMESTAMPTZ,
  override_status    TEXT CHECK (override_status IN ('APPROVED', 'HOLD', 'REJECTED')),
  override_reason    TEXT,
  overridden_by      TEXT REFERENCES users (id) ON DELETE RESTRICT,
  started_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at        TIMESTAMPTZ,
  UNIQUE (invoice_id, run_number)
);
CREATE INDEX runs_status_idx ON runs (status);
CREATE INDEX runs_started_at_idx ON runs (started_at DESC);

ALTER TABLE invoices
  ADD CONSTRAINT invoices_latest_run_fk FOREIGN KEY (latest_run_id) REFERENCES runs (id) ON DELETE RESTRICT;

-- What each approved invoice consumed from a purchase order. The audit trail behind
-- purchase_orders.invoiced_minor, and what makes the split-PO case explainable.
CREATE TABLE po_draws (
  id           TEXT PRIMARY KEY,
  po_id        TEXT NOT NULL REFERENCES purchase_orders (id) ON DELETE RESTRICT,
  invoice_id   TEXT NOT NULL REFERENCES invoices (id) ON DELETE RESTRICT,
  run_id       TEXT NOT NULL REFERENCES runs (id) ON DELETE RESTRICT,
  amount_minor BIGINT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- One invoice can only draw on one PO once.
  UNIQUE (po_id, invoice_id)
);

-- Every stage of every run, with its checks, persisted before the next stage starts.
-- This is the "everything that happened in between" the process has to be able to show.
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

-- The outbound vendor query. Drafted by AI or by template, verified by code, and
-- only sent by a person.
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

-- Every AI call, for the evaluation scorecard and the audit. Document text is
-- never stored here.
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
