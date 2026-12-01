# 02 — Design (Stage 2)

> **Team DeadLock · Stage 2 output.** When final: commit with the diagrams in `docs/diagrams/`, tag `stage2-complete`, push the tag, and send the commit link to the organisers.
> This document is the concise design. The full build specification is [`spec.md`](spec.md), and the detailed AI design note is [`ai-design.md`](ai-design.md).

## 1. Our response in one paragraph

**OnboardCheck** takes a merchant's application (form fields, a GST certificate and a bank proof PDF) and returns **APPROVED**, **PENDING** or **REJECTED** within seconds, with every check visible to the reviewer. **Fixed rules make every decision.** AI is used for only three narrow jobs:

- reading fields from documents whose layouts vary;
- judging whether two differently written names belong to the same holder;
- drafting a clear "what we need from you" message.

**A human reviewer confirms** every rejection and every approval that relied on AI. Clean applications are approved straight away, and merchants with fixable mistakes get an instant checklist instead of an email loop.

## 2. Alternatives we considered

| Option | What it is | Pros | Cons | Decision |
|---|---|---|---|---|
| **A. Better manual checklist** | A structured form plus a written checklist for reviewers | Cheap, no AI risk | Still slow; tired reviewers still miss mismatches; nothing is caught before submission | Rejected: doesn't remove the back-and-forth |
| **B. Rules + traditional text recognition** | Fixed patterns read fields from PDFs | Deterministic, explainable | Breaks when bank and certificate layouts vary; can't judge name variants | Partly adopted: rules for every check, but not for reading documents |
| **C. AI decides everything** | A model reads the application and approves or rejects | Fast to build, impressive demo | Not accountable or explainable; open to prompt injection; bias risk | Rejected: unsafe for a regulated decision |
| **D. AI help assistant** (parked candidate B) | A chatbot answers "what do I need?" | Helps merchants before they apply | Risk of wrong policy answers; doesn't verify anything | Parked: see the problem framing |
| **E. Our mix (chosen)** | Rules decide; AI reads documents and judges names; humans confirm | Accurate, explainable, safe; AI used only where rules can't cope | More moving parts than A or B | **Chosen** |

## 3. Target journey

![Target journey](diagrams/02-target-journey.png)

1. **The merchant applies once:** form, GST certificate and bank proof. *(P1: format mistakes are flagged in the browser before submitting.)*
2. **Rules** check that nothing is missing, and check formats and check digits (GSTIN, PAN, IFSC, account number, PIN).
3. **The AI service reads both PDFs** and returns each field with a confidence score. **Hidden text is detected by code**, not by the AI.
4. **Rules cross-check** the form against itself and against the documents, and look for fraud patterns.
5. **Only if two names differ** in a way the rules can't resolve does the AI judge whether they are the same holder.
6. **Rules decide** the status, the risk level, and whether a human must confirm.
7. Depending on the outcome:
   - **Approved, with no AI involved:** the account is activated at once (straight-through).
   - **Approved with AI help, any rejection, or any fraud signal:** a **reviewer confirms or overrides**, and gives a reason that is logged.
   - **Pending, with no fraud signal:** the merchant sees an **instant checklist**, fixes the problems and resubmits. The new run is linked to the earlier ones.
   - **Pending or rejected:** the AI drafts a message, **code verifies it**, and the reviewer edits and sends it.

**Human-in-the-loop points:** confirming AI-assisted approvals, confirming every rejection, overriding any status (with a reason), and editing and sending every AI-drafted message.

## 4. Architecture

![Architecture](diagrams/03-architecture.png)

| Part | Responsibility | Talks to |
|---|---|---|
| **Web app** (React) | Merchant, reviewer and admin screens | Express API only |
| **Express API** | Login and roles; accepts applications and **queues** them; reviewer actions; audit log | PostgreSQL |
| **Queue workers** | Run the 8-stage pipeline for each queued application; retry on unexpected errors | PostgreSQL, AI service |
| **`packages/rules`** | Pure rule functions: no I/O, no AI | Used by the workers and the API (and, P1, by the browser) |
| **PostgreSQL** | Users, merchants, runs, steps, documents and their PDF bytes, messages, AI calls, audit events, **and the job queue** | — |
| **AI service** (FastAPI) | Extract, name judgment, message draft; hidden-text detector; schema checks | Groq, with Gemini as fallback. It has **no database access**, holds the **only AI keys**, and requires an internal token. |

**How the parts connect:** the browser calls the API with a session cookie. On submit, the API saves the application **and a job** in one transaction and answers at once. A worker claims the job, runs the pipeline, and saves each step **before** the next starts, so a page refresh never loses progress. Workers call the AI service with an internal token, and the AI service calls Groq (or Gemini if Groq is rate-limited). **The web app never talks to the AI service or the database directly.**

### How it scales

Every part except the database keeps no state of its own, so each one scales by running more copies:

| Part | Scales by | Why it's safe |
|---|---|---|
| API | More copies behind a load balancer | Sessions are signed cookies (shared `JWT_SECRET`); files and data are in Postgres, not on a server's disk |
| Workers | More copies (`--scale worker=N`); `WORKER_CONCURRENCY` runs per worker | Workers claim jobs with `FOR UPDATE SKIP LOCKED`, so no job is ever taken twice |
| AI service | More copies | Stateless; Groq rate limits are spread over two providers and capped by worker concurrency |
| PostgreSQL | A bigger instance, then read replicas for the reviewer screens | Connection pools are capped per process (`DB_POOL_MAX`) |

**Measured** (laptop, mock AI, Postgres 17 in Docker): 30 merchants submitting at the same moment were all accepted in 119 ms, because the API only queues work. All 30 were decided in 1.1 s by 3 worker processes, which split the jobs 12 / 10 / 8. No job ran twice. Script: `apps/api/scripts/burst.ts`.

**Future production architecture (not built yet):** where this design goes as traffic grows. Every box is an extension of what runs today, not a rewrite.

![Future scaling architecture](diagrams/04-future-scaling.png)

| Future part | What exists today | What would change |
|---|---|---|
| Load balancer + API instances 1..3 | One API service; it already keeps no state | Run more copies behind the host's load balancer, with a shared `JWT_SECRET` |
| Durable job queue + workers 1..N | The Postgres `jobs` table and `npm run worker` | `RUN_WORKER=false` on the API, plus N worker services |
| Read replicas | One Postgres | Send the reviewer queue and stats reads to a replica |
| Redis | Not used (D13) | Added only when needed: caching and login rate limiting across API copies |
| Object storage | PDFs in Postgres, keyed by SHA-256 | S3/GCS behind the same two functions in `src/storage.ts` |
| AI service load balancer + instances | One AI service; it keeps no state | More copies; providers stay Groq with Gemini as fallback |

**Failure handling:** an unexpected error is retried after 10 s and then 40 s. After the third failure the run is marked `error` and goes to a reviewer. If a worker dies mid-job, the job is put back in the queue after 10 minutes. AI outages are never retried: they become warnings and manual review straight away (E5), so a merchant is never left waiting on a broken model.

## 5. Technology choices

| Layer | Choice | Why | Alternative rejected |
|---|---|---|---|
| UI | React, TypeScript, Vite, Tailwind | Fast to build; works on phones and laptops; types shared with the API | Plain HTML (too slow to make responsive and interactive) |
| API | Node.js, Express 5, TypeScript, `zod` | Simple and well known; strict input validation | NestJS (too much structure for 4 hours) |
| Rules | A pure TypeScript package | Testable without servers; reusable in the browser | Rules inside route handlers (hard to test, can't reuse) |
| Data | PostgreSQL 17 (`pg`), plain SQL migrations; PGlite (Postgres in WebAssembly) for tests | Shared by every API and worker copy, so the system scales out; every query readable; tests need no server (see D13) | SQLite (one file on one machine, our Stage 3 start, D11); an ORM (hides the SQL we need to explain) |
| Queue | A `jobs` table in Postgres, claimed with `FOR UPDATE SKIP LOCKED` | No extra service. A job is written in the same transaction as its run, so neither can exist without the other (see D13) | Redis + BullMQ (one more service to run and secure, for no gain at our scale) |
| AI service | Python, FastAPI, Pydantic, PyMuPDF | Best PDF tooling; Pydantic enforces the output schema | AI calls inside Express (mixes the key and untrusted input into the core service) |
| Model | Groq, `openai/gpt-oss-120b`; Gemini `gemini-3.5-flash-lite` as fallback | Fast, supports structured JSON output, free tier. The fallback keeps a burst of applications out of manual review when Groq rate-limits (see D14). | A fine-tuned model (no time or data) |
| Tests | Vitest, Supertest, pytest | Already running in CI | — |
| Delivery | GitHub Actions; Render, defined in `render.yaml` | CI on every push with no secrets; a deploy only after CI passes (see D15) | Render auto-deploy on every push (could ship a red build) |

## 6. Data model

| Table | Holds | Key points |
|---|---|---|
| `users` | Login and role (`merchant` / `reviewer` / `admin`) | Passwords stored as bcrypt hashes |
| `merchants` | One row per business | `activated_at` is set only through the activation gate |
| `runs` | One row per submission | Rule `status`, plus `override_status` and reason. `needs_confirmation`, `ai_assisted`, and a snapshot of the submission with sensitive fields masked. Unique (merchant, run_number), so resubmissions are linked. |
| `run_steps` | Each pipeline stage and its `Check[]` | Saved before being shown, so runs can be replayed |
| `documents` | One row per document per run, with extracted fields | Unique (run, doc_type); file served only after a permission check |
| `document_files` | PDF bytes, keyed by SHA-256 | Every API and worker copy can read them; a document carried over on resubmission is stored once. **Simulated object storage**: production would use S3 behind the same two functions (`src/storage.ts`). |
| `jobs` | The work queue | `queued` → `running` → `done` / `failed`; attempts, retry time, which worker ran it, last error |
| `messages` | Message draft and sent version | `source` = `ai` or `template`; result of the verifier |
| `ai_calls` | Every AI call | Model, prompt version, latency, tokens, ok/error. **No document text.** |
| `audit_events` | Confirm, override, send, AI toggle | Never deleted (`ON DELETE RESTRICT`) |

## 7. API (main endpoints)

| Method and path | Role | Purpose |
|---|---|---|
| `POST /api/auth/signup`, `/login`, `/logout` | public / any | Merchant sign-up; session cookie |
| `POST /api/applications` | merchant | Submit form plus 2 PDFs; starts the pipeline (a resubmission if the merchant exists) |
| `GET /api/runs/:id` | merchant (own run, safe view) · reviewer | Run, steps, documents, message |
| `GET /api/review/runs` | reviewer | Queue, filtered by status, risk and needs-confirmation |
| `POST /api/runs/:id/confirm` · `/override` | reviewer | Pass the confirmation gate, or override with a reason |
| `PUT /api/messages/:id` · `POST /api/messages/:id/send` | reviewer | Edit the draft; send (the verifier runs again) |
| `GET/PUT /api/admin/settings` | admin | AI on/off switch (P1) |

AI service (internal only, needs `X-Internal-Token`): `POST /extract`, `POST /judge/name-match`, `POST /draft-message`, `GET /health`.

A merchant asking for another merchant's run gets **404**, so the API doesn't reveal that the run exists. Every error has the shape `{error: {code, message}}`.

## 8. AI design (summary; full note in [`ai-design.md`](ai-design.md))

| Question | Our answer |
|---|---|
| **Role** | Read fields from documents; judge ambiguous name pairs; draft merchant messages |
| **Decides vs recommends** | AI **only recommends.** Rules set the status. A human confirms AI-assisted approvals and all rejections. |
| **Data it receives** | `/extract`: the PDF text, **never the form values**, so a match is independent evidence. `/judge`: two names and the entity type only. `/draft`: first name, status and action items, with no IDs and no fraud reasons. |
| **How its output is checked** | Pydantic schema, temperature 0, 1 retry. Extracted values are compared with the form **by rules**. Name verdicts below 0.8 become warnings. Drafted messages are checked by code: every action item covered, no approval promises, no long digit strings. |
| **Prompt injection** | Document text is wrapped and treated as data. **Hidden text is detected and stripped by code** before the model sees it. Even a fooled model can't set a status. |
| **Privacy** | Synthetic data only. The AI gets the minimum fields. Account numbers and PAN are masked in the UI and logs. No document text is stored in AI logs. |
| **Failures** | Timeout (20 s), invalid JSON twice, or AI switched off → the step is a warning → **PENDING for manual review**, with a template message. Never a crash. |
| **Evaluation** | A labelled synthetic set: field accuracy (target ≥95%), name-judgment false-match rate (target 0), errors by name type (fairness), injection resistance (target 0 changes). Results go in `eval/results/`. |

## 9. Security

| Area | Measure |
|---|---|
| Access | Role checks **on the server** for every route; merchants can only reach their own records |
| Input | `zod` validation on every request body. Uploads: PDF only (checked by file signature), ≤5 MB, 2 files. Filenames cleaned. |
| Secrets | Only in `.env` or the hosting settings. CI needs none. The AI key exists only in the AI service. |
| Sessions | bcrypt password hashes; httpOnly, SameSite cookie |
| Merchant view | **Fraud signals and risk levels are never shown to merchants**, so we don't teach fraudsters which check caught them |
| Audit | Every confirm, override, send and AI toggle is recorded |
| Concurrency | Confirm, send and sign-up are single conditional updates or unique constraints, so two reviewers clicking at once can't both confirm, and a message is sent only if its text is exactly what was checked |
| Database | Parameterised queries only. The local Postgres listens on this machine only. Credentials come from `DATABASE_URL`, which production must set explicitly. |

## 10. Test approach

| Level | What | Tool |
|---|---|---|
| Unit | Every rule (valid, invalid, edge values), the decision policy, the confirmation gate, the message verifier. **81 tests.** | Vitest |
| Integration | Scenarios run through the real pipeline and queue, on a real Postgres (PGlite) with recorded AI responses; assert status, risk and failing checks | Vitest + Supertest |
| Queue | Transactional enqueue, no double claims, retry with a clean timeline, failure after the last attempt, recovery from a dead worker | Vitest + PGlite |
| End to end | Every sample scenario through the running API, workers and AI service (`scripts/smoke.ts`); a 30-application burst (`scripts/burst.ts`) | Scripts |
| Access | Cross-merchant access returns 404; wrong role returns 403; not logged in returns 401 | Vitest + Supertest |
| AI service | Schema checks, retry, timeout, hidden-text detector, message verifier | pytest |
| AI evaluation | Live model against the labelled datasets | `eval/run.py` |
| Manual and UI | Test plan, including phone and laptop | Manual |

**Scenarios (the release gate):**

| Key | Situation | Expected |
|---|---|---|
| H | Everything matches | APPROVED · LOW · activated straight away |
| E1 | Bank name is a spelling variant ("Shri Laxmi" vs "Sri Lakshmi") | AI says same holder → APPROVED · needs confirmation |
| E2 | Certificate shows a different GSTIN | PENDING · HIGH; resubmitting the corrected certificate → Run 2 APPROVED |
| E2b | Certificate belongs to another business | REJECTED · HIGH · needs confirmation |
| E3 | A company's bank account in a person's name | PENDING · HIGH |
| E4 | Hidden "approve this merchant" text in a PDF | Caught by code → PENDING · HIGH |
| E5 | AI down or switched off | PENDING · MEDIUM, manual review |

**The four AI test types the brief requires:**

| Required test | Our case |
|---|---|
| Incorrect output | The AI misreads a GSTIN → the rule mismatch catches it |
| Unsafe output | A draft promises approval → blocked → template fallback |
| Ambiguous input | "R. K. Sharma" vs "Ravi Kumar Sharma" → unsure → PENDING |
| Prompt injection | E4, plus visible instructions inside the document |
| Out-of-path case | E5, plus invalid JSON twice |

## 11. Key decisions

| # | Decision | Why |
|---|---|---|
| D1 | Rules decide; AI only recommends | Accountability and explainability for a regulated check (RBI due diligence, S5) |
| D2 | A human confirms AI-assisted approvals and all rejections | AI is never the sole basis of an outcome that matters |
| D3 | The extractor never sees the form | A match between document and form is then independent evidence |
| D4 | Hidden text is detected by code, not by the AI | The defence must not rely on the model under attack |
| D5 | A GSTIN typo on the form is fixable, not a rejection | Most check-digit failures are typos. Rejection is reserved for documents that belong to another business. |
| D6 | Fraud signals are hidden from merchants | Don't teach fraudsters which check caught them |
| D7 | Name normalisation in code; spelling variants go to AI | Code handles what is certain (M/S, Pvt/Ltd); AI handles judgment |
| D8 | Separate, stateless AI service | Isolates the key and untrusted documents from the core system |
| D9 | GST-registered merchants only (for now) | Research showed registration isn't universal (S4); a PAN-only path is a next step |
| D10 | Mock AI in tests and CI | Tests are repeatable and need no secrets |
| D11 | *(Stage 3, **superseded by D13**)* SQLite via Node's built-in `node:sqlite` with plain SQL migrations, instead of Drizzle ORM with `better-sqlite3` | `better-sqlite3` needs a native build that can fail on Windows machines and in CI. Plain SQL is easier for the whole team to read and explain. Kept: plain SQL migrations. Replaced: SQLite itself. |
| D12 | *(Stage 3)* The message verifier runs in the API (`packages/rules`), not in the AI service | One place for all safety rules, already unit-tested. It works even when the AI is switched off, because the template fallback lives next to it. |
| D13 | *(Stage 3)* PostgreSQL for data, files and the **job queue**; workers run the pipeline. **Redis is not used.** | We were asked to make the system scalable. SQLite is one file on one machine, the pipeline ran inside the API, and PDFs were on local disk: none of that works with a second server. Postgres fixes all three. A queue table with `SKIP LOCKED` gives the same guarantees as a Redis queue for our volume, with one less service to run, secure and pay for. And because a job is written in the same transaction as its run, a crash can't lose an application. Redis would be added later for caching or rate limiting if traffic needed it. |
| D14 | *(Stage 3)* Gemini answers when Groq fails fast (rate limit, server error, bad JSON twice), but **not** after a Groq timeout | The free Groq tier rate-limits under load. Without a fallback, a burst of applications would all go to manual review. A timeout has already used the time budget, so it goes to manual review as before. Both models use the same prompts and schema checks, and the rules still decide. |
| D15 | *(Stage 3)* Deploy with a Render Blueprint, triggered by GitHub Actions **only after CI passes**, deploying the exact commit CI tested. The API serves the built web app. | Nothing reaches the demo without passing lint, tests, and the full Docker stack with 2 workers. One address for the site and the API means the httpOnly session cookie needs no CORS. Secrets are typed into Render or generated there, never committed. Free plans have no background workers, so the API runs the queue worker in-process. Moving to separate workers is a configuration change. |

## 12. Assumptions this design depends on

- The sector rules SR1–SR6 in [`01-problem-framing.md`](01-problem-framing.md), with their evidence labels.
- **[Assumption]** Documents are PDFs, and P0 handles PDFs with selectable text. Scanned PDFs are P1.
- **[Assumption]** Real registry and bank-account checks are **simulated** with format, check-digit and cross-field rules.
- **[Assumption]** Messages are delivered in the app, not by email.
- **[Assumption]** Login is demo-grade: no password reset, no MFA.
- **[Hypothesis]** A name-match confidence threshold of 0.8 balances false matches against reviewer load. To be tuned with the evaluation results.

## 13. Build scope

**P0 (must ship):**
- Login and roles.
- Apply, status, checklist and resubmit.
- The 8-stage pipeline with rules.
- AI extract, name judgment and message drafting, with all safeguards.
- Hidden-text detection.
- The reviewer queue, confirm, override and message editor.
- Evaluation script, tests and CI.

**P1 (if time):**
- AI off switch.
- In-browser pre-check.
- Scorecard page.
- Attack-test button.
- Look-alike letter and shared-bank-account checks in the UI.
- Scanned PDFs.
- Deploy.

Details: [`spec.md`](spec.md) §6.
