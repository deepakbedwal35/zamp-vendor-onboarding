// Shared JSDoc domain typedefs for the API and worker (used across backend/api/src).
/**
 * @typedef {import('@ap/rules').ActionItem} ActionItem
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Counterfactual} Counterfactual
 * @typedef {import('@ap/rules').Currency} Currency
 * @typedef {import('@ap/rules').Decision} Decision
 * @typedef {import('@ap/rules').DraftMessage} DraftMessage
 * @typedef {import('@ap/rules').Extraction} Extraction
 * @typedef {import('@ap/rules').Invoice} Invoice
 * @typedef {import('@ap/rules').NameJudgment} NameJudgment
 * @typedef {import('@ap/rules').PurchaseOrder} PurchaseOrder
 * @typedef {import('@ap/rules').Status} Status
 * @typedef {import('@ap/rules').Vendor} Vendor
 */

/**
 * @typedef {Object} Config
 * @property {'development' | 'test' | 'production'} env
 * @property {number} port
 * @property {string} databaseUrl
 * @property {number} dbPoolMax
 * @property {{ embedded: boolean, concurrency: number, pollMs: number, staleAfterSeconds: number }} worker
 * @property {string} jwtSecret
 * @property {{ url: string, token: string, timeoutMs: number }} ai
 * @property {number} nameMatchThreshold
 * @property {number} maxUploadBytes
 * @property {boolean} demoMode
 * @property {string} samplesDir
 * @property {{ reviewerPassword: string, adminPassword: string, vendorPassword: string }} seed
 * @property {string | null} webDistDir
 */

/**
 * @typedef {'vendor' | 'reviewer' | 'admin'} Role
 * @typedef {Object} SessionUser
 * @property {string} id
 * @property {string} email
 * @property {Role} role
 */

/**
 * @typedef {Record<string, unknown>} Row
 * @typedef {Object} Db
 * @property {<T = Row>(sql: string, params?: unknown[]) => Promise<T[]>} query
 * @property {<T = Row>(sql: string, params?: unknown[]) => Promise<T | undefined>} one
 * @property {(sql: string) => Promise<void>} exec
 * @property {<T>(fn: (db: Db) => Promise<T>) => Promise<T>} tx
 * @property {() => Promise<void>} close
 */

/**
 * @typedef {Object} AiMeta
 * @property {string} model
 * @property {number} promptVersion
 * @property {number} latencyMs
 * @property {number} inputTokens
 * @property {number} outputTokens
 */

/**
 * The AI service's raw reading of a PDF, before the rules normalise it.
 * @typedef {Object} RawExtraction
 * @property {boolean} isScanned
 * @property {{ found: boolean, reasons: string[], snippets: string[] }} hiddenText
 * @property {Record<string, { value: string | null, confidence: number, provenance?: { page?: number, snippet?: string, source?: string } }>} fields
 * @property {Array<Record<string, { value: string | null, confidence: number }>>} lineItems
 */

/**
 * @typedef {Object} AiClient
 * @property {(file: Buffer, filename: string) => Promise<RawExtraction & { meta: AiMeta }>} extract
 * @property {(nameA: string, nameB: string, alsoTry?: string[]) => Promise<NameJudgment & { meta: AiMeta }>} judgeNames
 * @property {(input: { vendorName: string, invoiceNumber: string | null, status: Status, actionItems: ActionItem[] }) => Promise<DraftMessage & { meta: AiMeta }>} draftMessage
 */

/**
 * @typedef {Object} AppDeps
 * @property {Config} config
 * @property {Db} db
 * @property {AiClient} ai
 * @property {() => void} onQueued
 */

/**
 * @typedef {Object} Job
 * @property {string} id
 * @property {string} run_id
 * @property {number} attempts
 * @property {number} max_attempts
 */

/**
 * @typedef {Object} WorkerOptions
 * @property {number} concurrency
 * @property {number} pollMs
 * @property {number} staleAfterSeconds
 */

/**
 * The nine stages, in order. Each is persisted before the next begins, so a run
 * that fails halfway still shows everything that happened up to that point.
 * @typedef {'intake' | 'extraction' | 'integrity' | 'vendor' | 'name_judgment' | 'matching' | 'duplicates' | 'decision' | 'vendor_message'} Stage
 */

/**
 * @typedef {Object} InvoiceRow
 * @property {string} id
 * @property {string | null} submitted_by
 * @property {string | null} vendor_id
 * @property {string} filename
 * @property {string} sha256
 * @property {number} size_bytes
 * @property {boolean | null} is_scanned
 * @property {boolean} hidden_text_found
 * @property {{ invoice: Invoice, fieldMeta: Record<string, { confidence: number, provenance?: object }> } | null} extracted
 * @property {string | null} invoice_number
 * @property {string | null} invoice_date
 * @property {string | null} total_minor
 * @property {Currency | null} currency
 * @property {string | null} latest_run_id
 * @property {Date} created_at
 */

/**
 * @typedef {Object} RunRow
 * @property {string} id
 * @property {string} invoice_id
 * @property {number} run_number
 * @property {'running' | 'APPROVED' | 'HOLD' | 'REJECTED' | 'error'} status
 * @property {'LOW' | 'MEDIUM' | 'HIGH' | null} risk
 * @property {string | null} summary
 * @property {boolean} ai_assisted
 * @property {boolean} needs_confirmation
 * @property {boolean} has_fraud_signal
 * @property {boolean} quarantined
 * @property {ActionItem[]} action_items
 * @property {Counterfactual[]} counterfactuals
 * @property {string | null} matched_po_id
 * @property {'po_reference' | 'vendor_and_amount' | 'ambiguous' | 'none' | null} match_basis
 * @property {string | null} rules_version
 * @property {string | null} confirmed_by
 * @property {Date | null} confirmed_at
 * @property {Status | null} override_status
 * @property {string | null} override_reason
 * @property {string | null} overridden_by
 * @property {Date} started_at
 * @property {Date | null} finished_at
 */

/**
 * What a vendor sees about their own invoice. Deliberately coarser than the
 * reviewer's view: fraud signals and candidate PO scores are never shown.
 * @typedef {'checking' | 'accepted' | 'confirming' | 'action_needed' | 'under_review' | 'rejected'} VendorState
 */
