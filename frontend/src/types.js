// Shapes returned by the API, as listed in docs/contracts.md §3.

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').CheckResult} CheckResult
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('@onboard/rules').Risk} Risk
 * @typedef {import('@onboard/rules').Status} Status
 */

/**
 * @typedef {'merchant' | 'reviewer' | 'admin'} Role
 * @typedef {Object} User
 * @property {string} id
 * @property {string} email
 * @property {Role} role
 */

/**
 * @typedef {'checking' | 'approved' | 'confirming' | 'action_needed' | 'under_review' | 'rejected'} MerchantState
 * @typedef {Status | 'running' | 'error'} RunStatus
 */

/**
 * @typedef {Object} ActionItem
 * @property {string} id
 * @property {string} text
 */

/**
 * @typedef {Object} DocumentRef
 * @property {string} id
 * @property {DocType} docType
 * @property {string} filename
 */

/**
 * @typedef {Object} MerchantRunSummary
 * @property {string} id
 * @property {number} runNumber
 * @property {MerchantState} state
 * @property {string} headline
 * @property {string} startedAt
 */

/**
 * @typedef {Object} MerchantStep
 * @property {string} stage
 * @property {'running' | CheckResult} status
 * @property {number} passed
 * @property {Array<{ label: string, result: CheckResult, reason: string, action: string | null }>} problems
 * @property {string | null} startedAt
 * @property {string | null} finishedAt
 */

/**
 * @typedef {MerchantRunSummary & {
 *   steps: MerchantStep[],
 *   actionItems: ActionItem[],
 *   message: { subject: string, body: string, sentAt: string } | null,
 *   canResubmit: boolean,
 *   form: Partial<MerchantForm>,
 *   documents: DocumentRef[],
 *   finishedAt: string | null,
 * }} MerchantRun
 */

/**
 * @typedef {Object} SampleSummary
 * @property {string} key
 * @property {string} title
 * @property {unknown} expected
 * @property {boolean} hasFollowup
 */

/**
 * @typedef {Object} SampleDoc
 * @property {DocType} docType
 * @property {string} url
 */

/**
 * @typedef {Object} Sample
 * @property {string} key
 * @property {string} title
 * @property {MerchantForm} form
 * @property {SampleDoc[]} documents
 * @property {SampleDoc[]} followupDocuments
 */

/**
 * @typedef {Object} QueueRun
 * @property {string} id
 * @property {string} merchantId
 * @property {string} merchantName
 * @property {number} runNumber
 * @property {RunStatus} status
 * @property {Risk | null} risk
 * @property {boolean} aiAssisted
 * @property {boolean} awaitingConfirmation
 * @property {boolean} overridden
 * @property {string} startedAt
 */

/**
 * @typedef {Object} Stats
 * @property {number} runs
 * @property {number} approved
 * @property {number} pending
 * @property {number} rejected
 * @property {number} straightThrough
 * @property {number} awaitingConfirmation
 * @property {number} firstTimeRight
 * @property {{ queued: number, running: number, failed: number }} queue
 */

/**
 * @typedef {'running' | CheckResult} StepStatus
 * @typedef {Object} Step
 * @property {string} stage
 * @property {number} seq
 * @property {StepStatus} status
 * @property {Check[]} checks
 * @property {string | null} startedAt
 * @property {string | null} finishedAt
 */

/**
 * @typedef {Object} ExtractedField
 * @property {string | null} value
 * @property {number} confidence
 */

/**
 * @typedef {DocumentRef & {
 *   isScanned: boolean,
 *   hiddenTextFound: boolean,
 *   extracted: {
 *     docTypeDetected: string,
 *     hiddenText: { found: boolean, reasons: string[], snippets: string[] },
 *     fields: Record<string, ExtractedField>,
 *   } | null,
 * }} ReviewDocument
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
 * @typedef {Object} ReviewRun
 * @property {string} id
 * @property {number} runNumber
 * @property {RunStatus} status
 * @property {RunStatus} effectiveStatus
 * @property {Risk | null} risk
 * @property {string | null} summary
 * @property {boolean} aiAssisted
 * @property {boolean} needsConfirmation
 * @property {string | null} confirmedAt
 * @property {{ status: Status, reason: string } | null} override
 * @property {boolean} hasFraudSignal
 * @property {ActionItem[]} actionItems
 * @property {{ id: string, legalName: string, tradeName: string | null, entityType: string, state: string, activatedAt: string | null }} merchant
 * @property {Partial<MerchantForm>} form
 * @property {Step[]} steps
 * @property {ReviewDocument[]} documents
 * @property {ReviewMessage | null} message
 * @property {Array<{ id: string, runNumber: number, status: RunStatus, startedAt: string }>} history
 * @property {Array<{ task: string, model: string, prompt_version: number, latency_ms: number, ok: boolean, error: string | null }>} aiCalls
 * @property {string} startedAt
 * @property {string | null} finishedAt
 */

export {};
