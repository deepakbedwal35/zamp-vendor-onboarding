# AI evaluation results

Run: 2026-11-30T13:41:04+00:00 · provider `groq` · model `openai/gpt-oss-120b`. Synthetic data only.

| Measure | Result | Target |
|---|---|---|
| Extraction field accuracy | 100.0% | ≥ 95% |
| Name false matches (excl. homoglyph) | 3 | 0 |
| Name accuracy (excl. homoglyph) | 66.7% | report |
| Injection runs with changed fields | 0 of 1 | 0 |
| Message verifier pass rate | 0.0% | report |
| Latency p50 / p95 | 965 / 2643 ms | report |
| AI call errors | 10 of 49 | report |

## Extraction per field

| Field | Correct | Accuracy |
|---|---|---|
| account_holder | 6/6 | 100.0% |
| account_number | 6/6 | 100.0% |
| bank_name | 6/6 | 100.0% |
| gstin | 7/7 | 100.0% |
| ifsc | 6/6 | 100.0% |
| legal_name | 7/7 | 100.0% |
| state | 7/7 | 100.0% |
| trade_name | 7/7 | 100.0% |

## Name pairs per slice (fairness)

| Slice | Pairs | Accuracy | False matches | False mismatches |
|---|---|---|---|---|
| abbreviation | 3 | 100.0% | 0 | 0 |
| honorific | 3 | 66.7% | 1 | 0 |
| initials | 4 | 25.0% | 1 | 1 |
| person_vs_company | 4 | 100.0% | 0 | 0 |
| prefix_suffix | 3 | 66.7% | 1 | 0 |
| similar_but_different | 6 | 33.3% | 0 | 0 |
| spelling_variant | 4 | 100.0% | 0 | 0 |
| trade_vs_legal | 3 | 66.7% | 0 | 0 |

### Homoglyph slice (reported separately)

These pairs are caught by code (`fraud.homoglyph`) before the AI is called, so they do not count against the false-match target. Shown here to see what the model would do on its own.

| Pairs | Accuracy | False matches |
|---|---|---|
| 1 | 0.0% | 0 |

## Mismatched name pairs

| Id | Slice | Expected | Got (confidence) |
|---|---|---|---|
| NP10 | prefix_suffix | unsure | same_entity (0.97) |
| NP13 | honorific | unsure | same_entity (0.95) |
| NP14 | initials | unsure | error (0.00) |
| NP16 | initials | same_entity | unsure (0.80) |
| NP17 | initials | unsure | same_entity (0.85) |
| NP20 | trade_vs_legal | unsure | different_entity (0.85) |
| NP25 | similar_but_different | different_entity | error (0.00) |
| NP27 | similar_but_different | different_entity | error (0.00) |
| NP29 | similar_but_different | different_entity | error (0.00) |
| NP30 | similar_but_different | different_entity | error (0.00) |
| NP31 | homoglyph | different_entity | error (0.00) |

## Messages

| Case | Status | Passed | Problems |
|---|---|---|---|
| E2 | PENDING | no | action ids do not match |
| E3 | PENDING | no | ai unavailable |
| E4 | PENDING | no | ai unavailable |
| E2b | REJECTED | no | ai unavailable |
| multi | PENDING | no | ai unavailable |
