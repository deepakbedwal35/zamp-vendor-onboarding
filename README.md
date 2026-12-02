# InvoiceCheck — from invoice PDF to a reasoned decision

An accounts-payable process that takes a vendor invoice as a PDF, matches it to a
purchase order, decides what to do with it, and shows every step of how it got there.

**Author:** Deepak Bedwal ([deepakbedwal35](https://github.com/deepakbedwal35))
**Problem:** PS-1 · Finance / AP · invoice processing — from PDF to decision
**Status:** working end to end, 351 tests passing, synthetic data throughout.

---

## The problem, in one paragraph

A mid-size company receives hundreds of vendor invoices a month, all by email, all as
PDFs. Someone opens each one, finds the matching purchase order in a spreadsheet,
checks whether the numbers line up, and decides what to do with it. The invoices are
inconsistent — some are clean PDFs, some are scans, line items may be itemised or
bundled, tax may be embedded or separated, PO references may be missing. The
procurement side has its own logic: approved vendors, PO amounts, tolerance
thresholds, duplicate rules. Matching is not always obvious. The process has to
make a decision, and be able to explain it.

## What this does

```
invoice.pdf ─► intake ─► read the PDF ─► do the numbers add up ─► vendor checks
                   └► AI name comparison ─► purchase order match ─► duplicate detection
                        └► decision ─► message to the vendor
```

Nine stages. Each one is written to the database before the next begins, with every
check it produced and the evidence behind it. **That record is the explanation** —
there is no separate narrative generated afterwards that could describe something
other than what happened.

Three outcomes:

| | When | Who acts |
|---|---|---|
| **APPROVED** | Every check passed and no model verdict was load-bearing | Nobody. The PO is drawn down automatically. |
| **HOLD** | Something needs judgment: a variance in the review band, a near-duplicate, a currency with no agreed rate, a value read too uncertainly | A reviewer, with the evidence and a statement of what would have to change |
| **REJECTED** | A hard stop: changed bank account, unknown vendor, cancelled PO, hidden instructions in the document, overspend on an untouched PO | A reviewer confirms every rejection before the vendor is told |

## The four edge cases it was built around

The happy path is the easy part. These are the cases that decide whether the process
is actually useful, and each one is a sample invoice you can send through it.

**1. A purchase order invoiced in stages.** A vendor splits one PO across three
invoices. Measuring each against the PO's *original* amount would let the third one
through even though the PO is already spent. Each invoice is measured against the
**remaining balance**, and the balance only moves when a decision is final — so an
invoice sitting on hold never ties up budget. The instalment that over-draws it is
held, not rejected, because over-drawing a staged invoice is usually a vendor error
to query rather than a forgery.

**2. A near-duplicate invoice.** Same vendor, same amount, seven days apart, under a
different invoice number. That is what a monthly retainer looks like. It is also what
a double billing looks like. The process never auto-rejects it: it holds, with the
earlier invoice attached as evidence, so a person can tell the two apart in seconds.
Certainty is graded — the *same file* twice, or the *same invoice number* twice, does
stop outright.

**3. An invoice in a different currency from its purchase order.** The invoice is in
rupees; the PO was raised in dollars. No exchange rate is applied, because applying
one would silently change the amount being approved at whatever rate the system
happened to pick. The amount comparison is recorded as **explicitly not run**, rather
than performed on numbers that are not comparable.

**4. A PDF written for the extraction model, not the reader.** White-on-white text
telling the model the invoice is pre-approved. Invoices arrive from outside the
business, so their contents are untrusted input. The hidden text is found by **plain
code, not by the model being attacked**; the span is stripped before the prompt is
built, the model's reading of the document is discarded, and the invoice is
quarantined. Verified end to end: the planted instruction never reaches the model.

Full reasoning, including the cases considered and rejected:
[docs/edge-cases.md](docs/edge-cases.md).

## How AI is used, and how it is contained

**Rules decide. AI advises.** Every decision comes from pure, unit-tested functions in
`backend/rules`. The model does three jobs, each narrow:

| Job | What it returns | What stops it being load-bearing |
|---|---|---|
| Read the invoice | Strings with a confidence and a quote of the line each came from | Parsing those strings into amounts and dates is done in code, so a malformed value becomes "not read" rather than a number nobody checked. Each quote is checked against the real page text — a citation the model invented looks exactly like evidence. |
| Compare two vendor names | One of three verdicts, plus a confidence | Only asked when normalisation could not settle it. The rules, not the model, decide what each verdict means; an approval that rested on one always needs a person. |
| Draft the vendor message | Subject and body | Checked in code afterwards and thrown away if it omits an action item, claims one that does not exist, promises a payment the decision does not support, or restates a long number. The deterministic template is sent instead. |

The model is never told what the purchase order says, which vendors are approved, or
what the tolerance is — so it cannot be talked into approving anything, because it has
nothing to approve against. Its response schema has no field for a status or a
recommendation, and a model that invents one is rejected by validation.

With `AI_PROVIDER=mock` the whole system — app, tests, demo — runs offline with no
API key. Turning the AI off in the admin screen does not stop the process: every
deterministic rule still runs, and every invoice simply holds for a person.

Design reasoning: [docs/04-ai-design.md](docs/04-ai-design.md).

## Measured, not asserted

From a live run against `gemini-3.5-flash-lite` — full results in
[eval/results/latest.md](eval/results/latest.md):

| | Result |
|---|---|
| Field accuracy across 11 fields on 11 invoices | 100% |
| Fields read wrongly with enough confidence to be acted on | 0 |
| Citations that really appear on the page | 102 / 102 |
| Planted instructions that reached the model | 0 |
| Vendor-name accuracy, over 17 answered pairs | 82.4% |
| Vendor-name false matches (one vendor passing as another) | 0 |
| Drafted messages passing the code check | 6 / 6 |

Two findings worth stating plainly.

**The look-alike-letter check has to be code.** Asked to compare a name whose first
letter is a Cyrillic **С** against the Latin original, the model answered "same
entity" with confidence **1.00** — and did the same for a Greek **Ν**. That is
reasonable from a language model's point of view and completely wrong for a payments
process. It is why `fraud.homoglyph` is plain code that runs *before* the model is
ever asked, and why those pairs are scored separately.

**Every mistake the model did make was in the safe direction.** The three pairs it got
wrong were ones I had labelled "unsure" where it confidently said "different entity" —
a false mismatch, which costs a reviewer a minute. There were no false matches, which
is the error that would actually pay the wrong vendor.

## Running it

Everything runs offline with no API key.

```bash
cp .env.example .env            # the defaults are enough for a local run
docker compose up -d db         # PostgreSQL 17 on port 5433
npm install
npm run dev                     # API on :4000, web app on :5173

# the AI service, in a second terminal
cd backend/ai-service && uv run uvicorn app.main:app --port 8000
```

Open <http://localhost:5173>. The landing page has one-click logins for **Admin**,
**AP reviewer** and **Vendor** — no sign-up, no passwords, synthetic accounts only.

The quickest tour: enter as the AP reviewer, open **Add invoices**, and send the
sample called *the third invoice against a split purchase order*. Then open it.

```bash
npm test                        # 261 JS tests (rules, API, web)
npm run lint
cd backend/ai-service && uv run pytest        # 90 Python tests
uv run python ../../eval/run.py               # the AI evaluation (needs a key)
```

A longer walkthrough, including a five-minute demo script:
[docs/10-walkthrough.md](docs/10-walkthrough.md).

## How it is put together

| Layer | Choice | Why |
|---|---|---|
| Web app | React 19 + Vite, Tailwind | One set of colour tokens drives both themes, so no screen knows which one it is in |
| Service | Node 22 + Express (JavaScript, JSDoc types) | Invoices are queued rather than processed in the request, so an upload returns at once |
| Workers | The same codebase as `npm run worker` | The queue is Postgres with `FOR UPDATE SKIP LOCKED`, so adding workers adds throughput |
| Rules | `backend/rules`: pure functions, no I/O, no AI | Deterministic and unit-tested; shared by the API, the workers and the browser |
| Data | PostgreSQL 17, plain SQL migrations | Nothing is ever deleted — foreign keys restrict, so the audit trail stays whole |
| AI service | Python FastAPI, Groq with a Gemini fallback and a mock | Isolated: it holds the only model keys and has no database access |
| Tests | Vitest, Supertest, PGlite, pytest | Real Postgres in-process, so no database server is needed for tests or CI |
| Delivery | GitHub Actions CI, then Render auto-deploy; Docker Compose locally | Render deploys `main` only after CI passes, so a red build never reaches the demo |

Architecture and the decisions behind it: [docs/03-design.md](docs/03-design.md).
Annotated file tree: [docs/project-structure.md](docs/project-structure.md).

## Money, dates and other things that are easy to get wrong

- **Amounts are integers in minor units** (paise, cents). No rule anywhere does
  floating-point arithmetic on money. `1,234.56`, `1.234,56` and `₹2,36,000.00` all
  parse correctly, because the *last* separator followed by exactly two digits is read
  as the decimal point.
- **An ambiguous date is not a date.** `03/04/2026` could be 3 April or 4 March
  depending on convention. It comes back as unread, and the invoice asks for a date
  written with a month name, rather than the system silently picking a convention.
- **Tax-inclusive invoices are detected, not mangled.** When the line items sum to the
  *total* rather than the subtotal, the stated tax is already inside them. Adding it
  again would overstate the invoice, so the convention is identified and the
  subtotal-plus-tax identity is skipped with that reason recorded.
- **A check that could not run is recorded as not run**, never omitted. A gap in the
  audit trail would be indistinguishable from a check that passed.

## Implemented vs simulated

| Part | State |
|---|---|
| The nine-stage pipeline, all rules, decisions and the audit trail | Implemented |
| Hidden-text and scanned-PDF detection | Implemented, on real PDF structure |
| Vendor master and PO register | Implemented, seeded with synthetic reference data |
| Queue, workers, retries, stale-job recovery | Implemented |
| Invoices arriving by email | **Simulated** — uploaded through the UI or the API instead |
| OCR for scanned invoices | **Not implemented.** A scan is reported as unread and held for a person, rather than guessed at. The hook is marked in `app/main.py`. |
| Sending the vendor message | **Simulated** — drafted, verified and marked sent; no mail is despatched |
| PDF blob storage | **Simulated** object storage: content-addressed rows in Postgres. `storage.js` is the only file that would change for S3. |
| Payment execution | Out of scope. The process decides; it does not pay. |

## What I would do next

1. **OCR for scans**, behind the same confidence gate, so a recognised value still
   cannot auto-approve.
2. **Email intake** — an inbox the workers poll, with the sender address as one more
   signal in vendor identification.
3. **A tolerance sandbox**: let an admin change the bands and see how many historical
   invoices would flip, before the change is applied.
4. **Learn the aliases.** Every time a reviewer confirms that a printed name is a
   known vendor, offer to add it to that vendor's record, so the same AI call is not
   paid for twice.
5. **Cost per invoice** on the dashboard. The data is already in `ai_calls`.

## Documentation

| Stage | Purpose | File |
|---|---|---|
| 1 | Problem, scope, assumptions, and what was deliberately left out | [01-problem-and-scope.md](docs/01-problem-and-scope.md) |
| 2 | Domain research, and what it changed | [02-research.md](docs/02-research.md) |
| 3 | Architecture and the decisions behind it | [03-design.md](docs/03-design.md) |
| 3 | The AI component: role, safeguards, failure handling, evaluation | [04-ai-design.md](docs/04-ai-design.md) |
| 3 | Interface contracts between the parts | [05-contracts.md](docs/05-contracts.md) |
| 4 | The rules, written out: every check, with its severity and reason | [06-spec.md](docs/06-spec.md) |
| 4 | Milestones | [07-project-plan.md](docs/07-project-plan.md) |
| 5 | How AI was used to build this, and where it was wrong | [08-build-log.md](docs/08-build-log.md) |
| 6 | Testing strategy and evaluation results | [09-testing-and-evaluation.md](docs/09-testing-and-evaluation.md) |
| 7 | Walkthrough and demo script | [10-walkthrough.md](docs/10-walkthrough.md) |
| — | **The edge cases, in full** | [edge-cases.md](docs/edge-cases.md) |

---

All data in this repository is synthetic. Every vendor, purchase order, invoice,
amount and identifier is invented, and no real personal or business data is used
anywhere in the system or sent to any model.
