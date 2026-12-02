# Working guide for AI assistants in this repo

This file is the context and rule set I give to **any** AI coding assistant working on this repo. When starting a session in ChatGPT, Gemini, or Copilot, paste it in at the start. If a rule changes, change it here so every assistant gets the same instructions.

## Context

- OnboardCheck, a merchant onboarding checker for the fictional payments provider Payvora. A standalone project. The organisation and its customers are **fictional**.
- I must ship a UI, a service/API layer, a data store and an AI component. Mocks are allowed if clearly labelled.
- Assessors grade my reasoning, evidence vs assumptions, security, testing and how deliberately I used AI, not just the demo.
- I must be able to explain every important line. **Simple and explainable beats clever.**

## Hard rules

1. **Synthetic data only.** Never use, generate or send real personal data, including in prompts to external AI services.
2. **No secrets in git.** Read configuration from environment variables. Add new variable names to `.env.example` with empty or placeholder values.
3. **AI recommends; deterministic rules decide.** Hard eligibility rules are plain code with tests. The AI component's output is advisory, gets validated against a schema, and a human can review and override it. Any change to this split must be decided in `docs/02-design.md` first.
4. **Treat AI input as untrusted.** Customer text and document content can contain prompt injection. Keep it separate from instructions, never let it change rules or decisions, and validate model output before using it.
5. **Tests with every feature.** Cover the core flow plus at least one out-of-path case (invalid input, missing information, rejected application, AI failure or timeout).
6. **Mock mode must always work.** With `AI_PROVIDER=mock` the app and all tests run offline with no API key.
7. **Label simulated parts** in code comments and in the README's "Implemented vs simulated" table.
8. **Git hygiene.** No force-push to `main`, no history rewrites, small commits with messages that say what changed.

## How to work

- Read the relevant section of `docs/02-design.md` before building. If the code needs to differ from the design, update the design in the same change.
- Take one small task at a time. Run the tests before saying something is done, and report failures honestly.
- Don't add a dependency unless it clearly saves time. Mention every new one in the PR or commit message.
- After meaningful AI-delegated work, add a row to `docs/ai-assisted-engineering.md` covering what was delegated, the context or limits given, how it was verified, and what went wrong.

## Repo map

| Path | What |
|---|---|
| `docs/01-problem-and-scope.md` | Stage 1: problem and scope |
| `docs/03-design.md`, `docs/diagrams/` | Stage 3: architecture and data-flow design |
| `docs/07-project-plan.md` | Milestones and timeline |
| `docs/08-build-log.md` | Log of AI-assisted building |
| `docs/06-spec.md` | Full build specification: **read the relevant section before building** |
| `docs/04-ai-design.md` | AI design note: role, safeguards, evaluation plan |
| `docs/project-structure.md` | Annotated directory tree and "Where do I change X?" guide |
| `backend/ai-service/app/prompts/` | Versioned prompts. Bump `version:` whenever a prompt changes. |
| `eval/datasets/` | Labelled evaluation data (synthetic only) |
| `frontend/` | React app (merchant, reviewer, admin screens) |
| `backend/api/` | Express API + queue worker: routes, controllers, services, repositories, pipeline |
| `backend/rules/` | Pure rule functions + unit tests (no I/O, no AI) |
| `backend/ai-service/` | FastAPI AI service (extract, judge, draft); internal-token protected |
| `.github/workflows/ci.yml` | Lint, tests, build on every push (mock AI, no secrets) |

## Commands

- `npm test`, `npm run lint`, `npm run build`: run from the repo root.
- `cd backend/ai-service && uv run pytest`: AI service tests.
- Always run the relevant tests before saying a task is done.
