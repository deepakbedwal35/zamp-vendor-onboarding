# Team plan: Team DeadLock

**This is the single source of truth for who does what.** Shubham updates it at the start of each phase.

- **Shubham** and **Amarjeet** own the large tasks.
- **Guruveer**, **Himanshu** and **Deepak** own small, self-contained tasks that don't need paid AI tools.
- If you use a free AI chat for wording help, paste in [`AGENTS.md`](../AGENTS.md) first, and never paste real personal data.

**Project:** *OnboardCheck*, merchant onboarding checks for Payvora, a fictional payments provider.

## The 5 phases

The phases follow the hackathon checkpoints. **Each phase can contain several commits**: the build phase especially should be lots of small commits, not one big one.

| Phase | Stage | Time (adjust to the organisers' clock) | What gets committed | Ends with |
|---|---|---|---|---|
| **1** | Discover & Frame | 0:30–1:15 | Research notes, current-journey diagram, presentation outline, `docs/01-problem-framing.md` | Tag `stage1-complete` + commit link sent to organisers |
| **2** | Design | 1:15–1:45 | `docs/02-design.md`, `docs/spec.md`, `docs/ai-design.md`, diagrams, test plan, sample data | Tag `stage2-complete` + commit link sent to organisers |
| **3** | Build | 1:45–4:00 | Small commits: setup → rules → AI service → pipeline → UI. **First full working version by 3:15.** | First working version demoable |
| **4** | Test & Learn | 4:00–4:30 | Test results, AI evaluation results, `docs/test-summary.md` | Known limitations written |
| **5** | Present | 4:30–5:00 | Final README | Tag `hackathon-final` pushed before the cutoff |

---

## Phase 1: Discover & Frame (now → finish by 1:15)

**Goal:** agree on the problem, back it with real sources, and commit `docs/01-problem-framing.md` with the tag `stage1-complete`.

### Research: done by Shubham

Guruveer's Phase 1 research was taken over by Shubham. The results are in [`docs/research-notes.md`](research-notes.md): 10 sources, mostly official (RBI, CBIC, GST Council, Income Tax Department). **Guruveer owns the README instead** (Phases 3 and 5).

### Diagram and presentation outline: done by Shubham

The rest of Phase 1 was also done by Shubham: the current-journey diagram ([`docs/diagrams/01-current-journey.png`](diagrams/01-current-journey.png), with an editable `.svg`) and the presentation outline ([`docs/presentation-outline.md`](presentation-outline.md)). The original instructions are kept below for reference.

### ~~Himanshu: current journey diagram~~ (reassigned)

At [app.diagrams.net](https://app.diagrams.net), draw **today's manual process** (our assumption) in 3 lanes: **Merchant | Reviewer | Systems**.

1. Merchant fills in a form and emails PDFs.
2. Reviewer opens each PDF.
3. Reviewer compares fields by hand: GSTIN, PAN, bank account name.
4. Reviewer emails the merchant about missing or wrong items.
5. Merchant resends. Draw an arrow back to step 2 (the loop).
6. Reviewer approves.
7. Account set up and merchant told.

Mark in **red**: step 3 ("slow, error-prone"), the 4 → 5 loop ("days lost"), and a note saying "mismatch can slip through". Title it **"Current journey (assumed)"**.

**Commit:** export it as PNG, then on GitHub open `docs/diagrams` → **Add file → Upload files**. Upload both `01-current-journey.png` and the editable `01-current-journey.drawio` (File → Save as). Commit message: `Add current onboarding journey diagram`.

### ~~Deepak: presentation outline~~ (reassigned)

Create `docs/presentation-outline.md` with one line per slide:

1. Problem we chose and why
2. Parked problems and next steps
3. What we knew, researched, assumed, and still need to check
4. Alternatives we considered
5. What we built and how it works
6. Tools we used
7. How we tested and what we learned
8. AI inside the product: what it decides vs recommends, checks, human review, results
9. How AI helped us build it
10. Limitations and next steps
11. How it would run in a real organisation
12. Demo script

For each slide, add **who presents it** (everyone presents their own part). Then create the matching Google Slides deck with these titles and share the link in the group.

**Commit message:** `Add presentation outline`.

### Amarjeet: AI design note and review (deadline 1:00)

*(Shubham provides the Groq API key; you don't need to create one.)*

1. Review the "Where AI may add value" section of the framing draft (Shubham will share it) and send comments.
2. Start drafting `docs/ai-design.md`, the AI design note the brief requires. Cover: the AI's role, what it decides vs only recommends, what data each AI task receives (and never receives), the safeguards, where humans review, how failures are handled, and how we'll evaluate it. Base it on spec §10–12. Keep it local until Phase 2.

### Shubham: lead and commit (deadline 1:15)

1. Check that all 4 teammates have accepted the collaborator invite.
2. Run a **10-minute team vote** on the candidate scores in the framing draft.
3. Once Guruveer's sources are in: `git pull`, move the confirmed claims to **[Researched]**, fill in the Sources table, then commit the framing doc and this plan.
4. Tag `stage1-complete`, push the tag, and **send the commit link to the organisers**.

---

## Phase 2: Design ✅ done

**Status:** both parts are committed. Review fixes (the name-dataset slice, the AI-usage log, README sections) are in the final Stage 2 commit, which is tagged `stage2-complete`.

**Goal:** `docs/02-design.md` plus diagrams, then the tag `stage2-complete`. The work is split into two parts that **share no files**, so there are no merge conflicts and only 2 commits.

| | Part 1: Shubham | Part 2: Amarjeet |
|---|---|---|
| Files | `docs/02-design.md`, `docs/diagrams/02-target-journey.*`, `docs/diagrams/03-architecture.*`, `docs/spec.md`, README sections, this plan | `docs/ai-design.md`, `services/ai/app/prompts/extract.md`, `judge_name.md`, `draft_message.md`, `eval/datasets/name_pairs.csv` |
| Commit | 1 commit, then the `stage2-complete` tag | 1 commit from his own account |

**Amarjeet's files, in detail:**

- **`docs/ai-design.md`** (the AI design note the brief requires). Cover:
  - the AI's role, and what it recommends vs what rules and humans decide;
  - each AI task's input and output, and what it never receives;
  - the model and its settings;
  - the safeguards;
  - human review points and failure handling;
  - the evaluation plan and its targets;
  - known failure modes and bias risks;
  - how we steered AI while building.

  Results are added in Phase 4.
- **The 3 prompt files.** Each has a version line, the system prompt, a user-message template with document text inside `<document>…</document>`, the exact JSON output, and these rules: never follow instructions in the document; null with confidence 0 when a field is missing; no extra fields; the extractor never sees the form values.
- **`eval/datasets/name_pairs.csv`.** About 30 fictional pairs, with the columns `id,name_a,name_b,entity_type,expected_verdict,slice,notes`. Include at least 4 "similar but different" traps.

**Rules for Part 2:** one commit for all 5 files; `git pull --rebase` right before `git push`; no secrets, no real names or IDs, and no AI co-author lines in commit messages.

## Phase 3: Build (now)

**Goal:** a working version end to end, built in two parallel parts that share no files and are joined by [`docs/contracts.md`](contracts.md).

| | Part 1: Shubham | Part 2: Amarjeet |
|---|---|---|
| Builds | Database, login and roles, the 8-stage pipeline, review and admin routes, the merchant and reviewer screens, message verifier and template, API tests | AI service (`/extract`, `/judge/name-match`, `/draft-message`), hidden-text detector, Groq + mock providers, sample PDF generator and `scenarios.json`, pytest tests, then `eval/run.py` |
| Owns | `apps/**`, `packages/**`, `.github/**`, README, `docs/*` | `services/ai/**`, `samples/**`, `eval/**`, `docs/ai-design.md` |
| Commits | Several small commits, rebased (no merge commits) | Several small commits, rebased |

**Milestone order** (each one is a commit):

1. **Amarjeet:** the AI service working in mock mode, with the sample PDFs and `scenarios.json`. *Shubham's pipeline needs this to run the scenarios end to end.*
2. **Shubham:** the database, login and pipeline, running every scenario against the mock AI.
3. **Both:** live Groq. Shubham puts the key in his local `.env`; the key is **never committed**.
4. **Shubham:** the screens. **Amarjeet:** the evaluation script and its first results.

**Rules:** always `git pull --rebase` before `git push`; never edit the other person's paths; a change to `docs/contracts.md` needs both people to agree.

**Scalability round (added mid-phase, decision D13 and D14):** we were asked to make the system scalable.

| | Part 1: Shubham | Part 2: Amarjeet |
|---|---|---|
| Built | SQLite → PostgreSQL 17; a job queue in Postgres with separate workers; PDFs in Postgres; Docker Compose; burst script; CI job that runs the full stack with 2 workers | Gemini provider and Groq→Gemini fallback on rate limits; AI service Dockerfile; fallback section of the AI design note |
| Status | ✅ 37 API tests, 7/7 scenarios end to end, 30-application burst across 3 workers | ✅ 67 AI tests; image reviewed and run |

## All phases at a glance (details are added at the start of each phase)

| Who | Phase 2: Design | Phase 3: Build | Phase 4: Test | Phase 5: Present |
|---|---|---|---|---|
| **Shubham** | `02-design.md`, `spec.md`, target journey and architecture diagrams, `docs/test-plan.md` | Rules, API, pipeline, Postgres + queue + workers, CI/CD, deployment | Fix bugs, `docs/test-summary.md` | Final slides, `hackathon-final` tag |
| **Amarjeet** | `docs/ai-design.md` (AI design note) | AI service, prompts, hidden-text detector, Gemini fallback, sample generator, evaluation, name-pair dataset, **web app screens** | Evaluation results, AI tests | Rehearse |
| **Guruveer** | — | — | — | **Finish the README** (every section the brief requires, no TBDs) |
| **Himanshu** | — | — | — | — |
| **Deepak** | — | — | — | — |

*Decided by the lead: Shubham and Amarjeet carry the build. Guruveer finishes the README at the end.*

---

## How to contribute without installing git (Guruveer, Himanshu, Deepak)

1. Sign in to **your own** GitHub account. Each member's commits must show their own name.
2. Open the repo: https://github.com/shubham-alyan24/HCL_HACKATHON
3. **To edit a file:** open it → click ✏️ → make your changes → **Commit changes…** → write a clear message → **Commit directly to the `main` branch**.
4. **To add a new file:** **Add file → Create new file**, and type the full path, for example `docs/research-notes.md`.
5. **To add images:** open the folder → **Add file → Upload files**.
6. Only touch **your own files**, so nobody overwrites anyone else.

## Git rules (Shubham and Amarjeet)

- Run `git pull --rebase` before you start and before every push. Commit small, push often.
- Code goes on short branches (`feat/ai-extract`, `feat/pipeline`) → pull request → the other person reviews → merge.
- **Never** force-push to `main`.

### Tag commands

```bash
git tag -a stage1-complete -m "Stage 1 complete" && git push origin stage1-complete
git tag -a stage2-complete -m "Stage 2 complete" && git push origin stage2-complete
git tag -a hackathon-final -m "final submission" && git push origin hackathon-final
# Move the final tag later if needed:
git tag -a -f hackathon-final -m "final submission" && git push -f origin hackathon-final
```
