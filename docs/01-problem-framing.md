# 01 — Problem framing (Stage 1)

> **Team DeadLock · Stage 1 output.** When final: commit, tag `stage1-complete`, push the tag, and send the commit link to the organisers.
> **Status:** DRAFT, under team review. Sources added; full notes are in [`research-notes.md`](research-notes.md).

## How we label claims

| Label | Meaning |
|---|---|
| **[Given]** | Stated in the challenge brief |
| **[Researched]** | Backed by a source we found (link in [Sources](#sources)) |
| **[Assumption]** | A condition we chose to assume for this exercise |
| **[Hypothesis]** | We believe it may be true, but it needs validating |

We do not invent evidence. A claim with no source stays an Assumption or a Hypothesis.

## Context and sector assumption

- **[Given]** The organisation is fictional and serves individual customers. Onboarding takes a prospective customer from first interest to an active relationship. It may involve collecting information, reviewing documents, deciding whether the customer can proceed, setting up the service, and communicating with the customer (brief §1–2).
- **[Given]** The sector is left open. Teams may name one and must list the rules they assume because of it (brief §2).
- **[Assumption]** Our organisation is **Payvora**, a fictional payments provider. Its customers are small **merchants, mainly sole proprietors (individuals running a business)**. They want to accept digital payments and receive payouts to their bank account.

**Rules we assume because of this sector.** Each one becomes **[Researched]** once a source is added.

| # | Assumed rule | Label | Source |
|---|---|---|---|
| SR1 | Merchants in scope are GST-registered and give a GSTIN | **[Assumption]**, a scoping choice. Research shows GST registration is only mandatory above a turnover threshold, so small unregistered merchants are out of scope (a known limitation). | S4, S4b |
| SR2 | A GSTIN has 15 characters: a 2-digit state code, the holder's 10-character PAN, an entity number, `Z`, and a check digit | **[Researched]** for the state code and PAN. **[Assumption]** for the entity number, `Z` and the check-digit algorithm (no official source found). | S1, S1b |
| SR3 | The 4th character of a PAN shows the holder type: `P` individual, `F` firm, `C` company | **[Researched]** | S2 |
| SR4 | An IFSC has 11 characters, and the 5th is always `0` | **[Researched]** | S3, S3b |
| SR5 | Payouts must go to a bank account in the merchant's own name. For a sole proprietor, that's the proprietor's name or trade name. | **[Assumption]** (no source found) | |
| SR6 | Onboarding needs proof of GST registration and proof of the bank account (a cancelled cheque or bank letter) | **[Researched]** that payment aggregators must do due diligence on merchants. **[Assumption]** for the exact documents. | S5 |

## Candidate problems

Our assumed picture of today's manual process: [`diagrams/01-current-journey.png`](diagrams/01-current-journey.png).

### Candidate A: incomplete or inconsistent merchant applications

- **Problem:** applications often have one of these faults:
  - missing documents, or the wrong document attached;
  - details that contradict each other: the bank account name vs the business name, the GSTIN vs the PAN, the GSTIN state vs the address, or the certificate vs the form.

  Reviewers find these by hand and go back and forth with the merchant, and subtle mismatches can slip through.
- **Who experiences it:**
  - Merchants face delay and repeated requests.
  - Onboarding reviewers do repetitive cross-checking by hand.
  - Payvora faces late activation and fraud or compliance exposure.
- **Why it matters:**
  - **[Given]** Reviewing information and documents, and deciding whether the customer can proceed, are core onboarding steps (brief §2, steps 4–5).
  - **[Researched]** In India, payment aggregators must carry out due diligence on the merchants they onboard, and since 1 January 2026 all new merchants must be onboarded to those requirements (S5). The checking can't be skipped, so doing it well matters.
  - **[Researched]** Mule bank accounts are a recognised route for fraud and money laundering in India, serious enough that the regulator's ecosystem built an AI tool to flag them (S6).
  - **[Hypothesis]** A payout account that the merchant doesn't own is a fraud signal in merchant onboarding specifically. S6 shows the fraud type exists, but not how often it appears at onboarding.
  - **[Hypothesis]** Each round of "please send X" adds days before the merchant can trade, and increases drop-off.
  - **[Hypothesis]** Comparing 10+ fields across a form and two PDFs by hand is exactly where tired reviewers make mistakes.
- **What supports our view:** brief steps 3–6 **[Given]**; S5, S6 **[Researched]**.
- **What is assumed or unknown:**
  - How often each type of error happens in real applications.
  - How long a manual review takes today.
  - Which mismatches reviewers miss most often.

### Candidate B: merchants don't know what they need before they start

- **Problem:** merchants start an application without knowing which documents or details are needed. They stall halfway or give up.
- **Who experiences it:** merchants, and Payvora's ability to win new merchants.
- **Why it matters:**
  - **[Given]** Onboarding can start through a digital channel without staff help (brief §5).
  - **[Researched]** In a survey of US adults, 61% had started an online application for a financial product and walked away, and only 1 in 10 of them tried again with the same institution (S7). That is US consumers, not Indian merchants.
  - **[Hypothesis]** Unclear requirements are a main cause of abandoned applications. S7 shows that abandonment is common, not why it happens.
- **What supports our view:** S7 **[Researched]**, with the caveat above.
- **What is assumed or unknown:** where merchants actually drop out, and whether the cause is requirements or something else, such as pricing or trust.

### Candidate C: chasing merchants by hand, with unclear requests

- **Problem:** when something is missing, a reviewer writes to the merchant by hand. The request is often vague or incomplete, the merchant replies with the wrong thing, and the loop repeats.
- **Who experiences it:** reviewers (their time) and merchants (confusion).
- **Why it matters:**
  - **[Given]** The customer receives an outcome or a request for further action (brief §2, step 6).
  - **[Hypothesis]** Vague requests cause repeated loops.
- **What is assumed or unknown:** how many loops a typical application goes through, and how much reviewer time goes into writing messages.

## How we chose

Each candidate is scored from 1 to 5 against the criteria below. *Scored by the team lead (Shubham).*

| Criterion | A | B | C |
|---|---|---|---|
| Real pain for more than one group | 5 | 4 | 3 |
| AI adds real value (not decoration) | 4 | 3 | 3 |
| Testable with synthetic data, including out-of-path cases | 5 | 2 | 4 |
| Buildable as a credible slice in our time | 4 | 4 | 5 |
| Clear to demo and defend | 5 | 3 | 3 |
| **Total** | **23** | **16** | **18** |

## Selected problem: A

**Problem statement:**

> Payvora's onboarding reviewers find incomplete or inconsistent merchant applications by hand, and late. This delays activation for genuine merchants, and lets subtle mismatches slip through, such as payouts to an account the merchant doesn't own.

**Why we chose it:**

- It scored highest.
- It affects merchants, reviewers and the organisation.
- It splits cleanly between what rules decide and where AI helps: reading documents in varied layouts, judging names spelled differently, and drafting clear messages.
- It naturally produces edge cases and attack cases to test.
- It also covers the core of Candidate C.

**Who is affected:** merchants applying to Payvora (first), onboarding reviewers (second), and Payvora's risk and compliance (third).

**What outcome would show improvement.** We measure these on our synthetic set, so for real use they remain **[Hypothesis]**.

| Measure | Today | Signal of improvement |
|---|---|---|
| First-time-right rate (first submission approved) | Unknown | Rises when merchants get an instant checklist |
| Straight-through rate (decided with no reviewer effort) | Unknown. [Assumption] Every case is reviewed by hand today. | A meaningful share of clean applications needs no reviewer |
| Reviewer touches per application | Unknown | Falls |
| Inconsistencies caught before approval | Unknown | 100% of our attack and edge-case scenarios |

**What remains uncertain:**

- How often each error type happens in reality.
- Whether reviewers will trust AI-assisted name judgments.
- The exact rules in a real regulated setting.
- How to handle merchants without GST registration.
- Whether merchants act on an instant checklist.

**How we would validate this with more time:**

- Interview 3–5 onboarding reviewers.
- Sample about 50 past applications and count error types and request loops.
- Run a pilot comparing time per case with and without the tool.
- Check our assumed rules SR1–SR6 against the regulator's own published rules.

### Where AI may add value, and where it should not

| AI may help with | Rules and humans must decide |
|---|---|
| Reading fields from PDFs whose layouts vary | Formats, check digits, logic that compares fields |
| Judging whether two differently written names are the same business | The final status and the activation of the account |
| Drafting a clear, complete message to the merchant | Any rejection (a human confirms) |

## Parked problems

| Candidate | Why we parked it | What we would do next |
|---|---|---|
| **B:** merchants don't know what they need | We can't credibly measure drop-off with synthetic data in a prototype. An AI policy assistant also risks giving confident but wrong policy answers. A's instant checklist partly helps already. | Measure where merchants drop out of the application. Then build an assistant that answers only from the policy text, with its quotes checked by code. |
| **C:** chasing merchants by hand | It is mostly a result of A. We fold its core into A through an AI-drafted message that code verifies, plus an instant checklist. | Add automatic reminders and track response times. Measure the number of loops per application. |

## Sources

Full quotes and notes on each source are in [`research-notes.md`](research-notes.md).

| # | Source | What it says | Supports |
|---|---|---|---|
| S1 | [GST Council: Registration under GST Law](https://gstcouncil.gov.in/sites/default/files/e-version-gst-flyers/Registration_under_GST_Law_new.pdf) | 15-digit GSTIN; first 2 digits are the state code, the next 10 are the PAN | SR2 |
| S1b | [GST e-invoice portal: error codes](https://einvoice1.gst.gov.in/others/geterrorcodes/INV) | "first two digits of the GSTIN should match the state code passed" | SR2 |
| S2 | [Income Tax Dept, Mumbai: About PAN](https://www.incometaxmumbai.gov.in/pan/about-pan/) | The 4th character of a PAN shows the holder's status: P individual, F firm, C company | SR3 |
| S3 | [RBI: NEFT FAQs](https://www.rbi.org.in/commonman/english/scripts/FAQs.aspx?Id=274) | IFSC: "The 5th character is 0 (zero)." | SR4 |
| S3b | [RBI: report](https://www.rbi.org.in/scripts/PublicationReportDetails.aspx?ID=695) | IFSC is an 11-character code; the first 4 identify the bank, the 5th is kept 0 | SR4 |
| S4 | [CBIC: CGST Act s.22](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter6/section22_v1.00.html) | Registration is required when aggregate turnover "exceeds twenty lakh rupees" | SR1 (limits it) |
| S4b | [CBIC: GST: An Update (2019)](https://cbic-gst.gov.in/pdf/01052019-GST-An-Update.pdf) | Goods suppliers must register "only if the turnover exceeds Rs.40 lakhs" | SR1 (limits it) |
| S5 | [RBI: Master Direction on Payment Aggregators](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12896) | Payment aggregators must do due diligence on merchants; new merchants have been onboarded to it since 1 Jan 2026 | A, SR6 |
| S6 | [DD News, Dec 2024](https://ddindia.co.in/2024/12/rbis-mulehunter-ai-proves-successful-in-detecting-fraudulent-bank-accounts/) | Mule accounts "are commonly used in money laundering schemes" | A |
| S7 | [Business Wire: Harris Poll (Nov 2026)](https://www.businesswire.com/news/home/20261117982094/en/Only-1-in-10-Americans-Who-Abandons-an-Online-Financial-Application-Returns-to-the-Same-Institution-Harris-Poll-Finds) | 61% of US adults have abandoned an online financial application | B |
