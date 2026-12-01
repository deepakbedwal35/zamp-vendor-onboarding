# Project structure

This document describes the repository layout, module dependency rules, and where to make common changes.

## Dependency rules

- **Backend API (`backend/api`):** `routes -> controllers -> services -> repositories -> db`
  - `http/routes/` maps URLs and role guards to `http/controllers/`.
  - `http/controllers/` parses/validates requests and calls `services/`.
  - `services/` implements business workflows and transactions.
  - `repositories/` contains **all** domain SQL; nothing outside `repositories/` (except `db/database.js` migrations) queries tables directly.
- **Rules (`backend/rules`):** pure deterministic functions with zero I/O and zero AI; imports nothing from `backend/api` or `frontend`.
- **AI service (`backend/ai-service`):** stateless FastAPI service; never touches the database.
- **Frontend (`frontend`):** `pages -> hooks -> services` (plus `pages -> components`, `context -> hooks`).

## Annotated tree

```text
.
├── AGENTS.md                           # Working brief and hard rules for AI coding assistants
├── Dockerfile.api                      # Multi-stage Docker build: frontend + backend/rules + backend/api
├── README.md                           # Project overview, setup, tests, and implemented vs simulated table
├── docker-compose.yml                  # Local Postgres + full-stack containers (ai, api, worker)
├── eslint.config.js                    # ESLint flat config for backend/ and frontend/ JS/JSX
├── package.json                        # Root workspace config and dev/build/test/lint scripts
├── render.yaml                         # Render Blueprint for onboardcheck, onboardcheck-ai, and Postgres
│
├── backend/
│   ├── ai-service/                     # Python FastAPI service for extraction, name judgment, and drafting
│   │   ├── Dockerfile                  # Container image for the AI service (non-root)
│   │   ├── pyproject.toml              # Python dependencies and pytest config
│   │   ├── app/
│   │   │   ├── main.py                 # FastAPI app and /health, /extract, /judge/name-match, /draft-message
│   │   │   ├── config.py               # Pydantic settings for Groq, Gemini, mock, and internal token
│   │   │   ├── schemas.py              # Request/response Pydantic models
│   │   │   ├── security.py             # X-Internal-Token verification
│   │   │   ├── detectors/
│   │   │   │   └── pdf_text.py         # PyMuPDF text extraction and hidden-text injection detector
│   │   │   ├── prompts/
│   │   │   │   ├── extract.md          # Versioned prompt for document field extraction
│   │   │   │   ├── judge_name.md       # Versioned prompt for ambiguous name-pair judgment
│   │   │   │   └── draft_message.md    # Versioned prompt for merchant follow-up message drafting
│   │   │   └── providers/
│   │   │       ├── base.py             # Abstract provider interface and AIUnavailable error
│   │   │       ├── groq_provider.py    # Groq API provider
│   │   │       ├── gemini_provider.py  # Gemini API provider
│   │   │       ├── fallback.py         # Groq -> Gemini fallback on fast failures
│   │   │       └── mock.py             # Offline deterministic mock provider
│   │   └── tests/                      # Pytest suite for AI service (mock provider)
│   │
│   ├── api/                            # Express API server and background queue worker (@onboard/api)
│   │   ├── package.json                # API dependencies and start/dev/worker/smoke/burst scripts
│   │   ├── scripts/
│   │   │   ├── client.js               # Cookie-keeping HTTP client for live scripts
│   │   │   ├── smoke.js                # End-to-end scenario smoke test against a running stack
│   │   │   └── burst.js                # Concurrent load test across multiple workers
│   │   └── src/
│   │       ├── server.js               # API process entrypoint (Express + optional embedded worker)
│   │       ├── worker.js               # Standalone queue worker process entrypoint
│   │       ├── types.js                # Shared JSDoc domain typedefs
│   │       ├── config/index.js         # Env loader and Zod config validation
│   │       ├── clients/ai.js           # HTTP client for backend/ai-service with Zod schema checks
│   │       ├── db/
│   │       │   ├── database.js         # pg Pool wrapper, transactions, and SQL migration runner
│   │       │   └── migrations/         # Plain SQL schema migrations (001_initial.sql, 002_job_queue.sql)
│   │       ├── storage/storage.js      # SHA-256 content-addressed PDF storage over Postgres
│   │       ├── jobs/
│   │       │   ├── queue.js            # Queue operations (enqueue, claim, retry backoff, stale sweep)
│   │       │   └── worker.js           # Worker polling loop and graceful shutdown
│   │       ├── pipeline/
│   │       │   ├── runPipeline.js      # Orchestrates the 8 onboarding stages and saves each step
│   │       │   └── stages/
│   │       │       ├── 01_intake.js            # Stage 1: application receipt
│   │       │       ├── 02_completeness.js      # Stage 2: required fields and documents
│   │       │       ├── 03_format.js            # Stage 3: GSTIN/PAN/IFSC/account/PIN formats
│   │       │       ├── 04_document_reading.js  # Stage 4: AI PDF extraction and quality checks
│   │       │       ├── 05_cross_checks.js      # Stage 5: form and document cross-checks
│   │       │       ├── 06_name_judgment.js     # Stage 6: AI name comparison + rule verdicts
│   │       │       ├── 07_decision.js          # Stage 7: deterministic decide() + activation
│   │       │       └── 08_merchant_message.js  # Stage 8: AI/template message draft + verifyMessage()
│   │       ├── views/views.js          # Merchant-safe and reviewer response mappers (D6 masking)
│   │       ├── repositories/           # All domain SQL queries (one file per table/aggregate)
│   │       │   ├── audit.js            # audit_events inserts
│   │       │   ├── documents.js        # documents queries and extraction updates
│   │       │   ├── files.js            # document_files SHA-256 blob queries
│   │       │   ├── jobs.js             # SKIP LOCKED jobs queue queries
│   │       │   ├── merchants.js        # merchants profile and activation queries
│   │       │   ├── messages.js         # messages draft/send queries
│   │       │   ├── runs.js             # runs, run_steps, ai_calls, and review stats queries
│   │       │   ├── settings.js         # settings (ai_enabled) queries
│   │       │   └── users.js            # users lookup and staff seeding queries
│   │       ├── services/               # Business workflows and transactions
│   │       │   ├── admin.js            # Runtime AI toggle
│   │       │   ├── applications.js     # Submission, document carryover, and merchant run list
│   │       │   ├── auth.js             # Signup, login, password hashing, and staff seeding
│   │       │   ├── review.js           # Queue, stats, confirm, override, and message send
│   │       │   └── samples.js          # Demo scenario loader and safe PDF path resolution
│   │       ├── http/
│   │       │   ├── app.js              # Express app factory, helmet, JSON/cookies, static web serving
│   │       │   ├── middleware/
│   │       │   │   ├── auth.js         # JWT session cookie and requireRole() middleware
│   │       │   │   └── error.js        # HttpError, Zod parse(), notFound(), errorHandler
│   │       │   ├── controllers/        # Parse requests, call services, send responses
│   │       │   │   ├── admin.js
│   │       │   │   ├── applications.js
│   │       │   │   ├── auth.js
│   │       │   │   ├── review.js
│   │       │   │   └── samples.js
│   │       │   └── routes/             # URL -> role guard -> controller mappings
│   │       │       ├── admin.js
│   │       │       ├── applications.js
│   │       │       ├── auth.js
│   │       │       └── review.js
│   │       ├── test/                   # PGlite + FakeAi test harness and synthetic scenarios
│   │       └── *.test.js               # API integration tests (access, app, queue, scenarios, web)
│   │
│   └── rules/                          # Pure deterministic rules package (@onboard/rules)
│       ├── package.json                # Exports ./src/index.js
│       └── src/                        # Check builders, format/cross/document/name/decision/message rules + tests
│
├── frontend/                           # React + Vite + Tailwind web app (@onboard/web)
│   ├── index.html                      # HTML shell loading /src/main.jsx
│   ├── package.json                    # Web dependencies and Vite/Vitest scripts
│   ├── vite.config.js                  # Vite config with /api proxy to localhost:4000
│   └── src/
│       ├── main.jsx                    # Browser entrypoint (QueryClientProvider + BrowserRouter + App)
│       ├── App.jsx                     # Route definitions and role-guarded layouts
│       ├── index.css                   # Tailwind CSS theme tokens and styles
│       ├── components/
│       │   ├── Layout.jsx              # Authenticated header and role-based navigation
│       │   └── ui/ui.jsx               # Reusable UI primitives (Badge, Button, Panel, Field, etc.)
│       ├── context/auth.jsx            # RequireRole and RoleHome route guards
│       ├── hooks/
│       │   ├── useMe.js                # Current-user query hook and role home helper
│       │   └── useNow.js               # Live ticking clock hook for running stages
│       ├── pages/                      # Screen components (Admin, Apply, AuthPages, Merchant, Review, ReviewRun)
│       ├── services/                   # API client wrapper (client.js) and per-resource API modules
│       └── utils/                      # Pure helpers (lib.js), JSDoc types (types.js), and unit tests (lib.test.js)
│
├── docs/                               # Design docs, spec, AI design note, diagrams, and this guide
├── eval/                               # AI evaluation runner (run.py), synthetic name pairs, and results
└── samples/                            # Synthetic PDF generator (generate.py), manifest, and sample PDFs
```

## Where do I change X?

| Task | Where to edit |
|---|---|
| **Add or update a validation/decision rule** | Add/update the pure function in `backend/rules/src/` (and export from `backend/rules/src/index.js`), add unit tests in `backend/rules/src/*.test.js`, and wire into the appropriate stage in `backend/api/src/pipeline/stages/`. |
| **Change a merchant/reviewer status message or headline** | Update `HEADLINES` in `backend/api/src/views/views.js` (merchant state headlines), `templateMessage()` / `verifyMessage()` in `backend/rules/src/messages.js`, or `stateBadge` / `statusBadge` in `frontend/src/utils/lib.js`. |
| **Add an API endpoint** | Add SQL in `backend/api/src/repositories/`, workflow logic in `backend/api/src/services/`, request parsing in `backend/api/src/http/controllers/`, and route mapping in `backend/api/src/http/routes/`. Add integration tests in `backend/api/src/*.test.js`. |
| **Add a frontend page** | Create the page in `frontend/src/pages/`, add any API calls in `frontend/src/services/`, add the route in `frontend/src/App.jsx`, and (if linked in the nav) update `NAV` in `frontend/src/components/Layout.jsx`. |
| **Add or update an AI prompt** | Edit the prompt Markdown file in `backend/ai-service/app/prompts/` (bump `version:`), update `backend/ai-service/app/schemas.py` / `providers/` if the output shape changes, and run `eval/run.py` + `pytest`. |
| **Add a database migration** | Add a numbered SQL file in `backend/api/src/db/migrations/` (e.g., `003_...sql`) and add corresponding queries in `backend/api/src/repositories/`. |
