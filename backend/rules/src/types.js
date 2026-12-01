// Shared JSDoc domain typedefs and DOC_TYPES constant (used across backend/rules, backend/api, frontend).
/**
 * @typedef {'pass' | 'warn' | 'fail'} CheckResult
 * @typedef {'info' | 'fixable' | 'critical'} Severity
 * @typedef {'sole_proprietor' | 'partnership' | 'company'} EntityType
 * @typedef {'APPROVED' | 'PENDING' | 'REJECTED'} Status
 * @typedef {'LOW' | 'MEDIUM' | 'HIGH'} Risk
 * @typedef {'tax_certificate' | 'bank_proof'} DocType
 */

export const DOC_TYPES = Object.freeze(['tax_certificate', 'bank_proof']);

/**
 * One verifiable rule outcome. Every stage of the pipeline produces these.
 * @typedef {Object} Check
 * @property {string} id - e.g. 'x.gstin_pan'
 * @property {string} label - short title shown in the reviewer timeline
 * @property {CheckResult} result
 * @property {Severity} severity
 * @property {boolean} [fraudSignal] - raises risk to HIGH; never shown to the merchant
 * @property {boolean} [aiAssisted] - the result relied on an AI judgment
 * @property {string} reason - plain English, for the reviewer
 * @property {Record<string, unknown>} [evidence] - values compared (masked where sensitive)
 * @property {string} [merchantAction] - what the merchant must do; safe to show them
 */

/**
 * The merchant's application form (India).
 * @typedef {Object} MerchantForm
 * @property {string} legalName
 * @property {string} [tradeName]
 * @property {EntityType} entityType
 * @property {string} addressLine
 * @property {string} city
 * @property {string} state
 * @property {string} pinCode
 * @property {string} contactName
 * @property {string} contactEmail
 * @property {string} gstin
 * @property {string} pan
 * @property {string} bankAccountHolder
 * @property {string} bankAccountNumber
 * @property {string} ifsc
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
 * @property {boolean} needsConfirmation - True when a reviewer must confirm before anything final happens (spec §11).
 * @property {boolean} hasFraudSignal - True when any non-pass check is a fraud signal: the merchant then only sees "Under review".
 * @property {ActionItem[]} actionItems
 * @property {string} summary
 */

/**
 * One field read from a document by the AI service (contracts §1).
 * @typedef {Object} ExtractedField
 * @property {string | null} value
 * @property {number} confidence
 */

/**
 * What the AI service returns for one document (contracts §1, camelCased).
 * @typedef {Object} Extraction
 * @property {DocType | 'other'} docTypeDetected
 * @property {boolean} isScanned
 * @property {{ found: boolean, reasons: string[], snippets: string[] }} hiddenText
 * @property {Record<string, ExtractedField>} fields
 */

/**
 * A name comparison the rules could not settle; the pipeline asks the AI name judge.
 * @typedef {Object} NameQuestion
 * @property {string} id
 * @property {string} label
 * @property {string} nameA
 * @property {string} nameB
 * @property {boolean} fraudOnMismatch
 * @property {Record<string, unknown>} evidence
 * @property {string[]} [alsoTry] - Other names the business is known by (e.g. a distinct trade name), tried only if nameA doesn't match.
 */

/**
 * @typedef {Object} DocumentChecks
 * @property {Check[]} checks
 * @property {NameQuestion[]} nameQuestions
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

/**
 * @typedef {'same_entity' | 'different_entity' | 'individual_person' | 'unsure'} NameVerdict
 * @typedef {Object} NameJudgment
 * @property {NameVerdict} verdict
 * @property {number} confidence
 * @property {string} reasoning
 */
