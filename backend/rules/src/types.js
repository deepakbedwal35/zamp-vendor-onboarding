// Shared JSDoc domain typedefs for invoice processing (used across backend/rules, backend/api, frontend).

/**
 * @typedef {'pass' | 'warn' | 'fail'} CheckResult
 * @typedef {'info' | 'fixable' | 'critical'} Severity
 * @typedef {'APPROVED' | 'HOLD' | 'REJECTED'} Status
 * @typedef {'LOW' | 'MEDIUM' | 'HIGH'} Risk
 * @typedef {'INR' | 'USD'} Currency
 * @typedef {'invoice' | 'supporting'} DocType
 */

export const DOC_TYPES = Object.freeze(['invoice', 'supporting']);
export const CURRENCIES = Object.freeze(['INR', 'USD']);
export const STATUSES = Object.freeze(['APPROVED', 'HOLD', 'REJECTED']);

/**
 * One verifiable rule outcome. Every stage of the pipeline produces these.
 * @typedef {Object} Check
 * @property {string} id - e.g. 'match.po_amount'
 * @property {string} label - short title shown in the reviewer timeline
 * @property {CheckResult} result
 * @property {Severity} severity - 'critical' on a fail forces REJECTED
 * @property {boolean} [fraudSignal] - raises risk to HIGH; never shown to the vendor
 * @property {boolean} [aiAssisted] - an AI reading contributed to this check
 * @property {boolean} [aiDecided] - the *outcome* of this check was settled by an AI
 *   judgment rather than by code. Extraction is always AI, so that alone is not
 *   enough; this marks the checks where a model's verdict is load-bearing, and it is
 *   what makes an approval require a human.
 * @property {string} reason - plain English, for the AP reviewer
 * @property {Record<string, unknown>} [evidence] - the values compared (masked where sensitive)
 * @property {string} [action] - what someone must do next; safe to send to the vendor
 * @property {Counterfactual} [counterfactual] - what would have to change for this check to pass
 */

/**
 * What would have to be different for a failing check to pass. Computed by the rules,
 * never written by the AI, so it is always arithmetically true.
 * @typedef {Object} Counterfactual
 * @property {string} text - e.g. "would pass if the total were 2,340.00 INR lower"
 * @property {string} [field] - the field that would have to change
 * @property {number} [deltaMinor] - signed change needed, in minor units
 */

/**
 * Where on the document a value was read from. The reviewer can click a field and see this.
 * @typedef {Object} Provenance
 * @property {number} [page] - 1-based page number
 * @property {string} [snippet] - the surrounding source text, verbatim
 * @property {'text_layer' | 'ocr' | 'inferred'} [source] - inferred = not printed, derived by the model
 */

/**
 * One field read from a document by the AI service, with confidence and provenance.
 * @template [T=string]
 * @typedef {Object} ExtractedField
 * @property {T | null} value
 * @property {number} confidence - 0..1
 * @property {Provenance} [provenance]
 */

/**
 * One row of the invoice's line-item table.
 * @typedef {Object} LineItem
 * @property {string} description
 * @property {number | null} quantity
 * @property {number | null} unitPriceMinor
 * @property {number | null} amountMinor
 * @property {number | null} [taxRate] - percent, when the row carries its own tax
 * @property {boolean} [taxInclusive] - the row amount already contains tax
 * @property {number} confidence
 * @property {Provenance} [provenance]
 */

/**
 * The invoice as read from the PDF, after normalisation. Amounts are integer minor units.
 * @typedef {Object} Invoice
 * @property {string | null} invoiceNumber
 * @property {string | null} invoiceDate - ISO yyyy-mm-dd
 * @property {string | null} dueDate
 * @property {string | null} vendorName
 * @property {string | null} vendorTaxId
 * @property {string | null} poReference
 * @property {Currency | null} currency
 * @property {number | null} subtotalMinor
 * @property {number | null} taxMinor
 * @property {number | null} totalMinor
 * @property {LineItem[]} lineItems
 * @property {string | null} [bankAccountLast4]
 */

/**
 * Per-field confidence and provenance for an Invoice, parallel to it by key.
 * @typedef {Record<string, { confidence: number, provenance?: Provenance }>} FieldMeta
 */

/**
 * What the AI service returns for one document.
 * @typedef {Object} Extraction
 * @property {boolean} isScanned - no usable text layer; values came from OCR
 * @property {{ found: boolean, reasons: string[], snippets: string[] }} hiddenText
 * @property {Invoice} invoice
 * @property {FieldMeta} fieldMeta
 */

/**
 * A purchase order from the procurement system.
 * @typedef {Object} PurchaseOrder
 * @property {string} id
 * @property {string} poNumber
 * @property {string} vendorId
 * @property {string} vendorName
 * @property {Currency} currency
 * @property {number} amountMinor - the PO's approved total
 * @property {number} invoicedMinor - already consumed by earlier invoices
 * @property {'open' | 'closed' | 'cancelled'} status
 * @property {string} issuedAt - ISO date
 * @property {boolean} [allowPartial] - the PO may be invoiced across several invoices
 */

/**
 * A vendor in the approved-vendor master.
 * @typedef {Object} Vendor
 * @property {string} id
 * @property {string} name
 * @property {string[]} [alsoKnownAs]
 * @property {string | null} [taxId]
 * @property {boolean} approved
 * @property {string | null} [bankAccountLast4] - the account we are allowed to pay
 */

/**
 * A previously processed invoice, used for duplicate detection.
 * @typedef {Object} InvoiceHistoryEntry
 * @property {string} id
 * @property {string | null} invoiceNumber
 * @property {string | null} invoiceDate
 * @property {string} vendorId
 * @property {number | null} totalMinor
 * @property {Currency | null} currency
 * @property {string | null} fileSha256
 * @property {Status} status
 */

/**
 * One scored PO candidate produced by the matcher.
 * @typedef {Object} MatchCandidate
 * @property {PurchaseOrder} po
 * @property {number} score - 0..1
 * @property {string[]} reasons - why it scored what it did, in plain English
 * @property {Record<string, number>} components - the individual signal scores
 */

/**
 * The matcher's conclusion.
 * @typedef {Object} MatchResult
 * @property {PurchaseOrder | null} matched - set only when one candidate is clearly best
 * @property {MatchCandidate[]} candidates - every candidate above the score floor, best first
 * @property {'po_reference' | 'vendor_and_amount' | 'ambiguous' | 'none'} basis
 */

/**
 * A vendor-name comparison the rules could not settle; the pipeline asks the AI judge.
 * @typedef {Object} NameQuestion
 * @property {string} id
 * @property {string} label
 * @property {string} nameA
 * @property {string} nameB
 * @property {boolean} fraudOnMismatch
 * @property {Record<string, unknown>} evidence
 * @property {string[]} [alsoTry] - other names the vendor is known by
 */

/**
 * @typedef {'same_entity' | 'different_entity' | 'unsure'} NameVerdict
 * @typedef {Object} NameJudgment
 * @property {NameVerdict} verdict
 * @property {number} confidence
 * @property {string} reasoning
 */

/**
 * @typedef {Object} ActionItem
 * @property {string} id
 * @property {string} text
 */

/**
 * @typedef {Object} Decision
 * @property {Status} status
 * @property {Risk} risk
 * @property {boolean} aiAssisted
 * @property {boolean} needsConfirmation - a human must confirm before this takes effect
 * @property {boolean} hasFraudSignal - never surfaced to the vendor
 * @property {boolean} quarantined - the document tried to manipulate the pipeline
 * @property {ActionItem[]} actionItems
 * @property {Counterfactual[]} counterfactuals
 * @property {string} summary
 */

/**
 * @typedef {Object} DraftMessage
 * @property {string} subject
 * @property {string} body
 * @property {string[]} coveredActionIds
 */

/**
 * @typedef {Object} Verification
 * @property {boolean} ok
 * @property {string[]} problems
 */
