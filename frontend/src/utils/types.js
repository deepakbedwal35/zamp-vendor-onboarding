// The shapes the API returns, as the screens consume them.

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').CheckResult} CheckResult
 * @typedef {import('@ap/rules').Counterfactual} Counterfactual
 * @typedef {import('@ap/rules').Currency} Currency
 * @typedef {import('@ap/rules').Invoice} Invoice
 * @typedef {import('@ap/rules').Provenance} Provenance
 * @typedef {import('@ap/rules').Risk} Risk
 * @typedef {import('@ap/rules').Status} Status
 */

/**
 * @typedef {'vendor' | 'reviewer' | 'admin'} Role
 * @typedef {Object} User
 * @property {string} id
 * @property {string} email
 * @property {Role} role
 */

/**
 * @typedef {Object} DemoAccount
 * @property {string} key
 * @property {string} label
 * @property {Role} role
 * @property {string} email
 */

/**
 * @typedef {Status | 'running' | 'error'} RunStatus
 * @typedef {'running' | CheckResult} StepStatus
 * @typedef {'checking' | 'accepted' | 'confirming' | 'action_needed' | 'under_review' | 'rejected'} VendorState
 */

/**
 * @typedef {Object} ActionItem
 * @property {string} id
 * @property {string} text
 */

/**
 * @typedef {Object} Step
 * @property {string} stage
 * @property {string} label
 * @property {number} seq
 * @property {StepStatus} status
 * @property {Check[]} checks
 * @property {string | null} startedAt
 * @property {string | null} finishedAt
 */

/**
 * @typedef {Object} FieldMetaEntry
 * @property {number} confidence
 * @property {Provenance} [provenance]
 */

/**
 * @typedef {Object} QueueInvoice
 * @property {string} invoiceId
 * @property {string | null} runId
 * @property {number | null} runNumber
 * @property {string | null} invoiceNumber
 * @property {string | null} invoiceDate
 * @property {string | null} vendorName
 * @property {string | null} poNumber
 * @property {string | null} matchBasis
 * @property {Currency | null} currency
 * @property {number | null} totalMinor
 * @property {string} totalFormatted
 * @property {string} filename
 * @property {boolean | null} isScanned
 * @property {RunStatus} status
 * @property {Risk | null} risk
 * @property {string | null} summary
 * @property {boolean} quarantined
 * @property {boolean} hasFraudSignal
 * @property {boolean} awaitingConfirmation
 * @property {boolean} overridden
 * @property {string} receivedAt
 */

/**
 * @typedef {Object} ReviewMessage
 * @property {string} id
 * @property {'draft' | 'sent'} status
 * @property {'ai' | 'template'} source
 * @property {string[]} notes
 * @property {string} subject
 * @property {string} body
 * @property {string | null} sentAt
 */

/**
 * @typedef {Object} MatchCandidateView
 * @property {string} poNumber
 * @property {number} score
 * @property {Record<string, number>} components
 * @property {string[]} reasons
 */

/**
 * @typedef {Object} PoDraw
 * @property {string} invoiceId
 * @property {string | null} invoiceNumber
 * @property {number} amountMinor
 * @property {string} createdAt
 */

/**
 * @typedef {Object} ReviewRun
 * @property {string} id
 * @property {string} invoiceId
 * @property {number} runNumber
 * @property {RunStatus} status
 * @property {RunStatus} effectiveStatus
 * @property {Risk | null} risk
 * @property {string | null} summary
 * @property {boolean} aiAssisted
 * @property {boolean} needsConfirmation
 * @property {string | null} confirmedAt
 * @property {boolean} quarantined
 * @property {boolean} hasFraudSignal
 * @property {{ status: Status, reason: string } | null} override
 * @property {ActionItem[]} actionItems
 * @property {Counterfactual[]} counterfactuals
 * @property {string | null} rulesVersion
 * @property {{ autoApprove: number, review: number }} policy
 * @property {{ filename: string, isScanned: boolean | null, url: string }} document
 * @property {(Invoice & { totalFormatted: string, subtotalFormatted: string, taxFormatted: string }) | null} invoice
 * @property {Record<string, FieldMetaEntry> | null} fieldMeta
 * @property {{ name: string, bankAccountLast4: string | null } | null} vendor
 * @property {{ id: string | null, poNumber: string | null, basis: string | null, draws: PoDraw[] }} purchaseOrder
 * @property {Step[]} steps
 * @property {ReviewMessage | null} message
 * @property {Array<{ id: string, runNumber: number, status: RunStatus, risk: Risk | null, rulesVersion: string | null, startedAt: string }>} history
 * @property {Array<{ task: string, model: string, prompt_version: number, latency_ms: number, input_tokens: number, output_tokens: number, ok: boolean, error: string | null }>} aiCalls
 * @property {string} startedAt
 * @property {string | null} finishedAt
 */

/**
 * @typedef {Object} VendorStep
 * @property {string} stage
 * @property {string} label
 * @property {StepStatus} status
 * @property {number} passed
 * @property {Array<{ label: string, result: CheckResult, reason: string, action: string | null }>} problems
 * @property {string | null} startedAt
 * @property {string | null} finishedAt
 */

/**
 * @typedef {Object} VendorRun
 * @property {string} id
 * @property {string} invoiceId
 * @property {number} runNumber
 * @property {VendorState} state
 * @property {string} headline
 * @property {{ invoiceNumber: string | null, invoiceDate: string | null, currency: Currency | null, totalFormatted: string, poReference: string | null } | null} invoice
 * @property {{ filename: string }} document
 * @property {VendorStep[]} steps
 * @property {ActionItem[]} actionItems
 * @property {{ subject: string, body: string, sentAt: string } | null} message
 * @property {string} startedAt
 * @property {string | null} finishedAt
 */

/**
 * @typedef {Object} VendorInvoiceSummary
 * @property {string} invoiceId
 * @property {string | null} runId
 * @property {string | null} invoiceNumber
 * @property {string | null} invoiceDate
 * @property {string} totalFormatted
 * @property {string} filename
 * @property {VendorState} state
 * @property {string} headline
 * @property {string} receivedAt
 */

/**
 * @typedef {Object} Stats
 * @property {number} runs
 * @property {number} approved
 * @property {number} held
 * @property {number} rejected
 * @property {number} straightThrough
 * @property {number} straightThroughRate
 * @property {number} awaitingConfirmation
 * @property {number} quarantined
 * @property {number} fraudSignals
 * @property {number} overridden
 * @property {number} invoices
 * @property {number} vendors
 * @property {number} purchaseOrders
 * @property {{ queued: number, running: number, failed: number }} queue
 */

/**
 * @typedef {Object} Scenario
 * @property {string} key
 * @property {string} title
 * @property {string} what
 * @property {string} why
 * @property {Status} expected
 * @property {boolean} edgeCase
 * @property {string} url
 */

/**
 * @typedef {Object} VendorRecord
 * @property {string} id
 * @property {string} name
 * @property {string[]} alsoKnownAs
 * @property {string | null} taxId
 * @property {boolean} approved
 * @property {string | null} bankAccountLast4
 */

/**
 * @typedef {Object} PoRecord
 * @property {string} id
 * @property {string} poNumber
 * @property {string} vendorName
 * @property {Currency} currency
 * @property {number} amountMinor
 * @property {number} invoicedMinor
 * @property {number} balanceMinor
 * @property {string} amountFormatted
 * @property {string} invoicedFormatted
 * @property {string} balanceFormatted
 * @property {'open' | 'closed' | 'cancelled'} status
 * @property {string} issuedAt
 * @property {boolean} allowPartial
 */

export {};
