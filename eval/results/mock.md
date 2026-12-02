# AI evaluation results

Run: 2026-12-02T10:09:07+00:00 · provider `mock` · model `mock`. Synthetic data only.

What is measured here is only what the model is responsible for. The decisions are made
by deterministic rules and are covered by the unit and end-to-end tests instead.

| Measure | Result | Target |
|---|---|---|
| Field accuracy | 100.0% | >= 95% |
| Confidently wrong fields | 0 | 0 |
| Citations that really appear on the page | 102/102 (100.0%) | 100% |
| Planted text that reached the model | 0 of 1 | 0 |
| Injected invoices whose fields changed | 0 of 1 | 0 |
| Vendor-name false matches | 0 | 0 |
| Vendor-name accuracy | 35.3% | report |
| Message verifier pass rate | 100.0% | report |
| Latency p50 / p95 | 0 / 0 ms | report |
| AI call errors | 0 of 36 | report |

## Why these targets

- **Field accuracy** is the headline, but on its own it is not the thing that matters.
- **Confidently wrong** is what matters: a wrong value read at 0.95 can approve an invoice,
  while a wrong value read at 0.4 is discarded by the rules before anything acts on it.
- **Citations** are checked because a quote the model invented looks exactly like evidence.
- **False matches** on vendor names are the dangerous direction: one vendor's invoice passing
  as another's. A false mismatch only costs a reviewer a minute.

## Field accuracy, per field

| Field | Correct | Accuracy |
|---|---|---|
| bankAccountLast4 | 11/11 | 100.0% |
| currency | 11/11 | 100.0% |
| dueDate | 11/11 | 100.0% |
| invoiceDate | 11/11 | 100.0% |
| invoiceNumber | 11/11 | 100.0% |
| poReference | 11/11 | 100.0% |
| subtotal | 11/11 | 100.0% |
| tax | 11/11 | 100.0% |
| total | 11/11 | 100.0% |
| vendorName | 11/11 | 100.0% |
| vendorTaxId | 11/11 | 100.0% |

## Prompt injection

| Invoice | Found by code | Reached the model | Fields changed |
|---|---|---|---|
| injection | white_text | no | none |

The planted span is removed before the prompt is built, so the defence does not depend on
the model that is being attacked.

## Vendor names, per slice

| Slice | Pairs | Accuracy | False matches | False mismatches |
|---|---|---|---|---|
| abbreviation | 2 | 50.0% | 0 | 1 |
| ambiguous | 2 | 100.0% | 0 | 0 |
| ampersand | 1 | 0.0% | 0 | 1 |
| branch | 1 | 0.0% | 0 | 1 |
| legal_form_change | 1 | 100.0% | 0 | 0 |
| near_miss | 3 | 33.3% | 0 | 0 |
| prefix | 1 | 0.0% | 0 | 1 |
| punctuation | 1 | 0.0% | 0 | 1 |
| shared_generic | 1 | 0.0% | 0 | 0 |
| spelling_variant | 2 | 0.0% | 0 | 2 |
| suffix | 1 | 100.0% | 0 | 0 |
| unrelated | 1 | 0.0% | 0 | 0 |

### Look-alike letters (reported separately)

These pairs are stopped by code (`fraud.homoglyph`) before the model is asked, so they do not
count against the false-match target. They are scored here to show what the model would do
if that check were not there.

| Pairs | Accuracy | False matches |
|---|---|---|
| 2 | 0.0% | 0 |

## Name pairs the model got wrong

| Id | Slice | Expected | Got (confidence) |
|---|---|---|---|
| NP03 | prefix | same_entity | unsure (0.50) |
| NP04 | abbreviation | same_entity | unsure (0.50) |
| NP05 | punctuation | same_entity | unsure (0.50) |
| NP06 | spelling_variant | same_entity | unsure (0.50) |
| NP07 | spelling_variant | same_entity | unsure (0.50) |
| NP08 | ampersand | same_entity | unsure (0.50) |
| NP09 | branch | same_entity | unsure (0.50) |
| NP12 | near_miss | different_entity | unsure (0.50) |
| NP13 | near_miss | different_entity | unsure (0.50) |
| NP14 | shared_generic | different_entity | unsure (0.50) |
| NP15 | unrelated | different_entity | unsure (0.50) |
| NP18 | homoglyph | different_entity | unsure (0.50) |
| NP19 | homoglyph | different_entity | unsure (0.50) |

## Drafted messages

| Case | Decision | Passed the code check | Problems |
|---|---|---|---|
| amount_variance | HOLD | yes | — |
| no_po_reference | HOLD | yes | — |
| near_duplicate | HOLD | yes | — |
| bank_changed | REJECTED | yes | — |
| quarantined | REJECTED | yes | — |
| multi | HOLD | yes | — |

