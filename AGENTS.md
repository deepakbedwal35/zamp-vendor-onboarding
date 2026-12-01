# Working brief for AI assistants in this repo

This file is the context and rule set we give to **any** AI coding assistant working on this repo. Teammates using ChatGPT, Gemini or Copilot should paste it in at the start of a session. If a rule changes, change it here so every assistant gets the same instructions.

## Context

- HCL Hackathon, "Customer Onboarding" challenge. The organisation and its customers are **fictional**.
- We must ship a UI, a service/API layer, a data store and an AI component. Mocks are allowed if clearly labelled.
- Assessors grade our reasoning, evidence vs assumptions, security, testing and how deliberately we used AI, not just the demo.
- Every team member must be able to explain every important line. **Simple and explainable beats clever.**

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
| `docs/01-problem-framing.md` | Stage 1 output (tag `stage1-complete`) |
| `docs/02-design.md`, `docs/diagrams/` | Stage 2 output (tag `stage2-complete`) |
| `docs/team-plan.md` | Who does what, timeline |
| `docs/ai-assisted-engineering.md` | Log of AI-assisted building |
| `docs/spec.md` | Full build specification: **read the relevant section before building** |
| `docs/ai-design.md` | AI design note: role, safeguards, evaluation plan |
| `services/ai/app/prompts/` | Versioned prompts. Bump `version:` whenever a prompt changes. |
| `eval/datasets/` | Labelled evaluation data (synthetic only) |
| `apps/web/` | React app (merchant, reviewer, admin screens) |
| `apps/api/` | Express API: pipeline, auth, decisions |
| `packages/rules/` | Pure rule functions + unit tests (no I/O, no AI) |
| `services/ai/` | FastAPI AI service (extract, judge, draft); internal-token protected |
| `.github/workflows/ci.yml` | Lint, typecheck, tests, build on every push (mock AI, no secrets) |

## Commands

- `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`: run from the repo root.
- `cd services/ai && uv run pytest`: AI service tests.
- Always run the relevant tests before saying a task is done.
