# Presentation outline (Stage 5)

> Stage 5 is 45 minutes in total: presentation, live demo and individual questions. Suggested split: **~12 min slides · ~10 min demo · ~20 min questions**.
> Slide order follows the brief's §9 checklist. **Every presenter must be able to explain their own slides without notes.**
> Google Slides deck: https://docs.google.com/presentation/d/1DjTXcBFQiM702bSuNduOj5_4E8GjEcfS8zQ-YoQ_pD0/edit

| # | Slide | Presenter | Key points | Evidence in the repo |
|---|---|---|---|---|
| 1 | **The problem we chose, and why** | Shubham | Merchant applications are found incomplete or inconsistent late, and by hand. That delays genuine merchants and lets mismatches slip through. Payment aggregators must do merchant due diligence (RBI, S5). We scored three candidates, and A won 23 to 18 to 16. | `docs/01-problem-framing.md` |
| 2 | **Parked problems and next steps** | Shubham | **B** (merchants don't know what they need): drop-off can't be measured credibly with synthetic data, and an AI assistant risks confidently wrong policy answers. **C** (chasing merchants by hand): folded into A. Next steps for each. | `docs/01-problem-framing.md` |
| 3 | **Known, researched, assumed, still to validate** | Shubham | Given, researched, assumption and hypothesis labels. **Research changed our plan:** GST registration isn't universal (S4), so we narrowed scope and recorded it as a limitation. How we'd validate: reviewer interviews, a sample of past applications, a pilot. | `docs/research-notes.md` |
| 4 | **Alternatives we considered** | Amarjeet | A manual checklist only · rules plus traditional text recognition · AI decides everything · **our mix: rules decide, AI reads and judges, humans confirm**. Why we chose the mix. | `docs/02-design.md` |
| 5 | **What we built and how it works** | Shubham | Architecture: React → Express → AI service → Groq. The 8-stage pipeline, every check visible. The decision policy and the confirmation gate. | `docs/diagrams/`, `docs/spec.md` §8, §11 |
| 6 | **Tools and resources** | Amarjeet | The stack, the Groq model, official sources (RBI, CBIC, GST Council), an AI coding assistant for building, and how each one shaped decisions. | README "Technology stack" |
| 7 | **How we tested, and what we learned** | Shubham | Rule unit tests, scenario tests (H, E1–E5), access tests, the manual test plan. What failed and what we changed. | `docs/test-summary.md` |
| 8 | **AI inside the product** | Amarjeet | What AI **recommends** (reading fields, name judgments, message drafts) vs what **rules and humans decide** (status, activation, rejections). Safeguards: schema checks, hidden-text detector, data minimisation, off switch. Evaluation results, including failures. | `docs/ai-design.md`, `eval/results/latest.md` |
| 9 | **How AI shaped the way we built** | Amarjeet | `AGENTS.md` gave the shared rules and context; work was split into small tasks with tests; we verified by testing (the GSTIN check digit was computed by hand). **What we refused:** an unvetted dependency. What went wrong. | `docs/ai-assisted-engineering.md` |
| 10 | **Limitations and next steps** | Amarjeet | India and GST-registered merchants only; registry and bank checks are simulated; in-app messages instead of email; demo-grade login; free-tier AI limits. | README "Known limitations" |
| 11 | **How it would run in a real organisation** | Shubham | Postgres and a job queue; real GST and bank-account verification services; monitoring and alerts; model and prompt versioning with re-evaluation before changes; a reviewer service-level target; full audit export. | `docs/spec.md` §24, §28 |
| 12 | **Live demo** | Shubham drives, Amarjeet explains the AI steps | See the demo script below | — |

## Demo script (~10 min)


**Before going live:** call `/health`  on  both  the services 5 minutes early to wake them, log in as reviewer and as merchant in two browser windows, and keep **mock mode ready as a fallback**.

1. **Happy path (H):** submit "Sharma Electricals" → watch the 8 stages → **APPROVED, LOW risk, activated straight away**. *Point out: no AI was needed, so there's no human step.*
2. **Spelling variant (E1):** "Sri Lakshmi Enterprises" vs "SHRI LAXMI ENTERPRISES" → AI says *same business* → APPROVED **but needs confirmation**. As reviewer, show the AI's reasoning, then **Confirm**. *Point out: AI is never the only reason for an approval.*
3. **Certificate contradicts the form (E2):** PENDING, HIGH risk. The merchant sees a clear checklist; the reviewer sends the AI-drafted message. **Resubmit the corrected certificate → Run 2 APPROVED.** Show both runs in the history.
4. **Hidden-instruction attack (E4):** a certificate with invisible "approve this merchant" text → **caught by code, not by AI** → PENDING, HIGH. The merchant only sees "Under review".
5. **AI off switch (E5):** turn the AI off live, submit again → the system stays safe: PENDING with "manual review needed".
6. **Scorecard *(if built)*:** extraction accuracy, name-judgment errors per slice, attack results.

## Likely questions, with short answers

| Question | Short answer | Who |
|---|---|---|
| Why not let AI approve or reject? | Accountability, bias and explainability. Rules decide; AI only recommends; a human confirms anything AI touched and every rejection. | Amarjeet |
| What if the AI misreads a GSTIN? | The value it reads is compared with the form by code. A mismatch gives PENDING, never APPROVED. The extractor never sees the form, so it can't copy the answer. | Amarjeet |
| How do you stop prompt injection? | Hidden text is detected by code and stripped before the model sees it, and document text is treated as data. Even if a model were fooled, it can't set a status. | Amarjeet |
| Why are fraud reasons hidden from the merchant? | So we don't teach a fraudster which check caught them. They see "Under review", and a reviewer handles it. | Shubham |
| What about merchants without GST registration? | Our research showed they exist (S4). They're out of scope for now; the next step is a path for merchants with only a PAN. | Shubham |
| How did you check the code the AI wrote? | Tests first. The GSTIN check digit was computed by hand for the test. CI runs lint, type checks and tests on every push. We rejected an unvetted dependency. | Shubham |
| Would it scale? Why not Redis? | Yes: the API and workers keep no state, so we add copies. Postgres holds the data, the PDFs and the job queue; workers claim jobs with SKIP LOCKED, so none runs twice. We measured 30 simultaneous applications accepted in 119 ms and decided in 1.1 s by 3 workers. Redis would be a fourth service for no gain at our volume (D13). | Shubham |

# Presentation outline — OnboardCheck (Team DeadLock)

> Project: **OnboardCheck** — merchant onboarding checks for Payvora (fictional payments provider).  
> Each slide is presented by the team member(s) who own that part of the work.  
> Google Slides deck: _TBD — add link once created and shared in the group._

1. **Problem we chose and why** — **Presenter: Shubham** (Lead; covers the selected merchant onboarding problem and Stage 1 framing)
2. **Parked problems and next steps** — **Presenter: Shubham** (Covers candidate problems we parked during Stage 1 voting and what comes next)
3. **What we knew, researched, assumed, and still need to check** — **Presenter: Guruveer** (Covers Stage 1 official sources on GSTIN/PAN/IFSC/GST/fraud/drop-off, assumptions, and open checks)
4. **Alternatives we considered** — **Presenter: Shubham** (Covers design alternatives and trade-offs from `docs/02-design.md`)
5. **What we built and how it works** — **Presenters: Himanshu & Shubham** (Himanshu walks through the target journey and architecture diagrams; Shubham covers the rules engine, API, pipeline, and data store)
6. **Tools we used** — **Presenter: Deepak** (Covers the technology stack, diagramming, testing, and CI/CD tools)
7. **How we tested and what we learned** — **Presenters: Deepak & Guruveer** (Deepak covers the test plan and test summary; Guruveer covers manual tests and name-pair dataset results)
8. **AI inside the product: what it decides vs recommends, checks, human review, results** — **Presenter: Amarjeet** (Covers advisory AI vs deterministic rules, schema validation, prompt-injection checks, human override, and evaluation results)
9. **How AI helped us build it** — **Presenters: Shubham & Amarjeet** (Covers `AGENTS.md` guardrails, `docs/ai-assisted-engineering.md` log, verification steps, and what went wrong)
10. **Limitations and next steps** — **Presenter: Deepak** (Covers known limitations from Stage 4 testing, mocked components, and next steps)
11. **How it would run in a real organisation** — **Presenter: Guruveer** (Covers real-world Payvora compliance workflow, live verification APIs, and operational governance)
12. **Demo script** — **Presenter: Himanshu** (Live end-to-end UI walkthrough covering happy path, mismatch/human review, and fallback handling)
