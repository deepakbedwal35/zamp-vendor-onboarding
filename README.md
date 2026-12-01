# OnboardCheck: merchant onboarding checks

**Team DeadLock · HCL Hackathon (Customer Onboarding)**

**Live demo:** https://onboardcheck-2hmd.onrender.com (synthetic data only; free hosting sleeps when idle, so the first load can take a minute)

> **Status:** ✅ Stages 1–4 complete: built, tested (including live models and the live deployment) and deployed. ⏳ Stage 5: presentation.
> This README is updated at the end of every stage. Sections marked _TBD_ are filled in as stages finish, and none may remain at `hackathon-final`.

## Stage checkpoints and deliverables

| Stage | Status | Tag | What it delivered |
|---|---|---|---|
| Setup (first 30 min) | ✅ Done | — | This README, [AGENTS.md](AGENTS.md) (rules for AI assistants), [.env.example](.env.example), [team plan](docs/team-plan.md) |
| **1. Discover & Frame** | ✅ Done | [`stage1-complete`](https://github.com/shubham-alyan24/HCL_HACKATHON/tree/stage1-complete) | [Problem framing](docs/01-problem-framing.md) (3 candidates, evidence labels, selection, parked problems) · [Research notes](docs/research-notes.md) (10 sources) · [Current journey diagram](docs/diagrams/01-current-journey.png) · [Presentation outline](docs/presentation-outline.md) |
| **2. Design** | ✅ Done | [`stage2-complete`](https://github.com/shubham-alyan24/HCL_HACKATHON/tree/stage2-complete) | [Design document](docs/02-design.md) (alternatives, journey, architecture, decisions, test approach) · [AI design note](docs/ai-design.md) · [Full spec](docs/spec.md) · [Target journey](docs/diagrams/02-target-journey.png) and [architecture](docs/diagrams/03-architecture.png) diagrams · [Prompts](services/ai/app/prompts/) · [Name-pair evaluation data](eval/datasets/name_pairs.csv) |
| **3. Build** | ✅ Done | — | [`packages/rules`](packages/rules/src) (81 tests); the API with login, review routes and the 8-stage [pipeline](apps/api/src/pipeline/pipeline.ts) run by **queue workers** on **PostgreSQL** (42 tests); the [AI service](services/ai/) with Groq, Gemini fallback and mock mode (73 tests); the [web app](apps/web/) for merchants, reviewers and admins (11 tests); [Docker Compose](docker-compose.yml); [deployment](render.yaml) through GitHub Actions. **Live:** https://onboardcheck-2hmd.onrender.com |
| **4. Test & Learn** | ✅ Done | — | [Test plan and results](docs/test-summary.md) (every scenario in 4 environments, including live models and the live deployment; what testing found and fixed) · [AI evaluation results](eval/results/latest.md) |
| **5. Present** | ⏳ Now | `hackathon-final` | [Presentation outline](docs/presentation-outline.md), [live demo](https://onboardcheck-2hmd.onrender.com) |

## Team

**Team name:** DeadLock

| Member | GitHub account | Main responsibility |
|---|---|---|
| Shubham Alyan | [shubham-alyan24](https://github.com/shubham-alyan24) | Lead: problem framing, design, rules, API, web app, CI/CD |
| Amarjeet | [Amarjeet0538](https://github.com/Amarjeet0538) | AI component: AI design note, prompts, AI service, evaluation |
| Guruveer Singh | [GuruveerSingh85](https://github.com/GuruveerSingh85) | Final README |
| Himanshu | [himanshuthukran4170-oss](https://github.com/himanshuthukran4170-oss) | Team member |
| Deepak Kumar | [deepakbedwal35](https://github.com/deepakbedwal35) | Team member |

Who does what at each stage: [docs/team-plan.md](docs/team-plan.md).

## Selected problem

**Sector (our assumption):** Payvora, a fictional payments provider whose customers are small merchants, mostly sole proprietors.

> Payvora's onboarding reviewers find incomplete or inconsistent merchant applications by hand, and late. This delays activation for genuine merchants, and lets subtle mismatches slip through, such as payouts to an account the merchant doesn't own.

Payment aggregators in India must do due diligence on the merchants they onboard (RBI, source S5). Full framing, evidence and assumptions: [docs/01-problem-framing.md](docs/01-problem-framing.md).

## Parked candidate problems

| Candidate | Why we parked it | What we would do next |
|---|---|---|
| Merchants don't know what they need before they start | Drop-off can't be measured credibly with synthetic data, and an AI help assistant risks confident but wrong policy answers | Measure where merchants drop out, then build an assistant that answers only from the policy text, with its quotes checked by code |
| Chasing merchants by hand, with unclear requests | Mostly a consequence of the selected problem; its core is folded into our solution (an instant checklist plus a verified message) | Automatic reminders and response-time tracking |

## Solution summary

**OnboardCheck** checks a merchant's application (form, GST certificate and bank proof) in seconds and returns **APPROVED**, **PENDING** or **REJECTED**, with every check visible.

- **Rules make every decision.**
- **AI only recommends:** it reads the documents, judges names that are written differently, and drafts the message to the merchant.
- **A human confirms** every rejection and every approval that relied on AI.
- **Merchants with fixable mistakes get an instant checklist** instead of an email loop.
- **Fraud signals are never shown to merchants.**

Design: [docs/02-design.md](docs/02-design.md) · Full specification: [docs/spec.md](docs/spec.md)

## Technology stack

| Layer | Choice | Why |
|---|---|---|
| User interface | React + TypeScript + Vite, Tailwind CSS | Fast to build, works on phones and laptops |
| Service / API | Node.js + Express (TypeScript) | Accepts applications and queues them; reviewer actions |
| Queue workers | Same codebase (`npm run worker`) | Run the 8-stage pipeline; add more to handle more load |
| Business rules | `packages/rules`: pure TypeScript functions | Deterministic, unit-tested; shared by the API and the browser |
| Data store | PostgreSQL 17 with plain SQL migrations; also holds the PDFs and the job queue | Shared by every API and worker copy, so the system scales out (decision D13) |
| AI component | Python FastAPI service calling Groq, with Gemini as fallback and a mock mode | Isolated: no database access, holds the only AI keys |
| Tests | Vitest, Supertest, PGlite (real Postgres in-process), pytest | No database server needed for tests or CI |
| Delivery | GitHub Actions: CI on every push, then a deploy to Render only if CI passed; Docker Compose locally | A red build never reaches the demo |

## Setup and run

Requires Node.js 22+, Python 3.12+, [uv](https://docs.astral.sh/uv/) and Docker.

```bash
cp .env.example .env                      # set AI_INTERNAL_TOKEN (any long random value); AI_PROVIDER=mock needs no key
docker compose up -d db                   # PostgreSQL 17 on localhost:5433 (port 5433 avoids clashing with a local Postgres)
npm install                               # installs web, API and rules packages
npm run dev                               # API on :4000 (with a built-in queue worker) + web app on :5173
cd services/ai && uv sync && uv run uvicorn app.main:app --reload --port 8000
```

**Scaling demo:** run the API without its built-in worker, start 3 separate workers, then submit 30 applications at once.

```bash
RUN_WORKER=false npm run start -w @onboard/api      # terminal 1: the API only queues work
npm run worker -w @onboard/api                      # terminals 2, 3, 4: one worker each
BURST_COUNT=30 DATABASE_URL=postgres://onboard:onboard-local-dev@localhost:5433/onboardcheck npm run burst -w @onboard/api
```

Measured on a laptop with the mock AI: 30 simultaneous applications were accepted in 119 ms and all decided in 1.1 s, with the 3 workers sharing the jobs 12 / 10 / 8 and no job run twice. How each part scales: [docs/02-design.md](docs/02-design.md) §4. Where it goes next as traffic grows (load-balanced API copies, N workers, read replicas, Redis for caching and rate limits, object storage, several AI service copies): [future scaling architecture](docs/diagrams/04-future-scaling.png). That diagram is a plan, not built yet.

**Everything in containers:** `docker compose --profile full up --build --scale worker=3`. CI builds this stack on every push, runs it with 2 workers, and plays every scenario plus a 20-application burst against it (the `stack` job). On Windows, prefix the build with `BUILDX_BAKE_ENTITLEMENTS_FS=0`: Docker's newer build engine mishandles Windows paths to Dockerfiles.

## Tests

```bash
npm test                                  # rules + API (Vitest; the API tests use PGlite, so no database server is needed)
npm run lint && npm run typecheck
cd services/ai && uv run pytest           # AI service (mock provider, no key needed)
```

CI runs all of these on every push (`.github/workflows/ci.yml`), then starts the full stack in Docker with 2 workers and runs every scenario and a burst against it. The test approach and the scenarios that cover the core flow and out-of-path cases are in [docs/02-design.md](docs/02-design.md) §10. The test plan and results: [docs/test-summary.md](docs/test-summary.md).

## Deployment

The demo runs on Render (free plans), defined in [`render.yaml`](render.yaml):

- **`onboardcheck`**: the API, which also serves the built web app (one address, so the login cookie needs no CORS), plus a built-in queue worker.
- **`onboardcheck-ai`**: the AI service.
- **`onboardcheck-db`**: Postgres, reachable only from those services.

**How a change reaches the demo:** push to `main` → CI (lint, tests, the full Docker stack with 2 workers) → only if CI passed, [`deploy.yml`](.github/workflows/deploy.yml) asks Render to deploy **that exact commit**, the AI service first, then the API.

**One-time setup:**

1. Render → New → **Blueprint** → choose this repo. When Render asks, type in `GROQ_API_KEY`, `GEMINI_API_KEY`, `SEED_REVIEWER_PASSWORD` and `SEED_ADMIN_PASSWORD`. `JWT_SECRET` and the internal token are generated by Render, so nobody ever sees them.
2. In each service: Settings → **Deploy Hook** → copy it. In GitHub: Settings → Secrets and variables → Actions → add `RENDER_DEPLOY_HOOK_API` and `RENDER_DEPLOY_HOOK_AI`. Optionally add the variable `DEMO_URL`, the site's address, so the workflow checks it answers.

Free services sleep when idle, so open the site a minute before presenting. Queued applications wait safely in Postgres while the service sleeps.

## Implemented vs simulated

| Component | Type | Status now |
|---|---|---|
| Business rules (formats, check digits, cross-checks, document checks, decision policy, message verifier) | **Implemented** | ✅ Done: 81 unit tests |
| API (Express): queue a run, review, confirm, override, messages, admin switch | **Implemented** | ✅ Done: 37 tests (every scenario, the queue, access control, upload checks) |
| Queue and workers: Postgres job queue (`SKIP LOCKED`), retries with backoff, recovery from a dead worker | **Implemented** | ✅ Done; 3 workers tested with a 30-application burst |
| Web app (React) | **Implemented** | Skeleton; screens in Stage 3 |
| Data store | **Implemented** (PostgreSQL 17, plain SQL migrations) | ✅ Done |
| Document file storage | **Simulated object storage**: PDFs are stored in Postgres, keyed by SHA-256; production would use S3 behind the same two functions | ✅ Done |
| AI service (FastAPI) | **Implemented**: live Groq model with Gemini fallback, plus a **mock** provider for tests and CI | ✅ Done: all 7 scenarios pass end to end with **live Groq**; when Groq hit its rate limit (8 times in one run), Gemini answered every call |
| Login | **Implemented**, demo-grade (bcrypt hashes, httpOnly session cookie, pre-made reviewer and admin accounts) | ✅ Done |
| GST registry and bank-account verification | **Simulated** with format, check-digit and cross-field rules | By design (no real lookups) |
| Email to merchants | **Simulated**: messages are delivered in the app | ✅ API done; screen next |
| Deployment: Render via GitHub Actions, gated on CI | **Implemented** | ✅ Live at https://onboardcheck-2hmd.onrender.com. All 7 scenarios pass against it with the real models. |
| Merchant documents | **Synthetic** PDFs generated by a script | ✅ Done: 6 scenarios plus a follow-up |

## Assumptions

Each assumption is labelled with its evidence in [docs/01-problem-framing.md](docs/01-problem-framing.md) and [docs/02-design.md](docs/02-design.md) §12.

- **Sector:** Payvora is a fictional payments provider; its customers are small merchants, mostly sole proprietors.
- **In scope:** GST-registered merchants only. Our research showed registration is only mandatory above a turnover threshold, so this is a scoping choice.
- **Checks:** GSTIN, PAN and IFSC structure rules are researched from official sources. The GSTIN check-digit algorithm and "payouts must go to the merchant's own account" are assumptions.
- **Simulated:** real GST registry and bank-account verification are simulated with format, check-digit and cross-field rules.
- **Documents:** PDFs with selectable text in P0; scanned PDFs in P1.
- **Messaging and login:** messages are delivered in the app, not by email. Login is demo-grade.

## Known limitations

- **Registry and bank checks are simulated** with format, check-digit and cross-field rules. There are no real GST or bank lookups.
- **GST-registered merchants only.** Registration isn't universal (our research, source S4); a PAN-only path is a next step.
- **Scanned PDFs aren't read yet.** They get low confidence and go to manual review (the vision model is P1).
- **The name judge** can struggle with transliterations, initials, and trade versus legal names. That's why a human confirms every AI-assisted approval.
- **Small evaluation set:** 31 labelled name pairs and 6 document scenarios, all synthetic. Good for catching regressions; too small for strong accuracy claims.
- **Free hosting:** the services sleep when idle (the first load takes about a minute), the free database has time and size limits, and one API process also runs the queue worker. Separate workers are a configuration change.
- **Free-tier AI rate limits:** Groq rate-limits under bursts; Gemini takes over. If both fail, the case goes to manual review, never to an automatic approval.
- **Demo-grade login and messaging:** no password reset, MFA or login rate limiting; messages are delivered in the app, not by email.
- **Document storage:** PDFs are kept in Postgres (simulated object storage). Production would use S3 behind the same two functions.

## AI design note

The full note is [docs/ai-design.md](docs/ai-design.md).

| Topic | Summary |
|---|---|
| **Model / service** | Groq, `openai/gpt-oss-120b`, temperature 0, JSON-schema output. Gemini `gemini-3.5-flash-lite` answers if Groq is rate-limited. A mock provider is used for tests and CI. |
| **What AI does** | Reads fields from documents, judges ambiguous name pairs, drafts merchant messages. **It never sets a status.** |
| **Prompts and context** | Versioned prompt files in [`services/ai/app/prompts/`](services/ai/app/prompts/). Each task gets only the fields it needs; the extractor never sees the form values. |
| **Guardrails** | Document text is treated as untrusted data. Hidden text is detected by code. Schema checks with 1 retry. Confidence thresholds (0.7 / 0.8). A code verifier checks drafted messages. A human confirms AI-assisted approvals and all rejections. |
| **Evaluation** | Field accuracy, name-judgment false-match rate (target 0) and per-slice fairness, injection resistance: [`eval/`](eval/). **Live results** ([`eval/results/latest.md`](eval/results/latest.md)): extraction **100%** of fields (target ≥ 95%, met); prompt injection changed **0** fields (met); name judgment made **3 false matches** (target 0, **not met**): the model was over-confident on pairs labelled "unsure" (initials, honorifics, prefixes). That's why every AI-assisted approval waits for a human, and raising the 0.8 threshold or adding examples to the prompt is the next step. Free-tier rate limits hit both models late in the run (10 of 49 calls failed); those cases go to manual review, never to approval. |
| **Known failure modes** | Transliterated names, initials, trade vs legal names, similar-but-different businesses (see the note, §9) |

## How we used AI to build this

We work with AI coding assistants deliberately:

- [AGENTS.md](AGENTS.md) holds the shared rules and context we give any AI assistant working in this repo.
- [docs/ai-assisted-engineering.md](docs/ai-assisted-engineering.md) logs what we delegated, what context and limits we gave, how we checked the result, and what went wrong.

## Data and secrets

- Every person, document and record in this repo is **synthetic**.
- No secrets are committed. Configuration goes through `.env`, which is ignored by git. See `.env.example` for the variable names.
