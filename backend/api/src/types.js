// Shared JSDoc domain typedefs for the API and worker (used across backend/api/src).
/**
 * @typedef {import('@onboard/rules').ActionItem} ActionItem
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('@onboard/rules').DraftMessage} DraftMessage
 * @typedef {import('@onboard/rules').EntityType} EntityType
 * @typedef {import('@onboard/rules').Extraction} Extraction
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('@onboard/rules').NameJudgment} NameJudgment
 * @typedef {import('@onboard/rules').Status} Status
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
 * @property {number} confidenceThreshold
 * @property {number} nameMatchThreshold
 * @property {boolean} demoMode
 * @property {string} samplesDir
 * @property {{ reviewerPassword: string, adminPassword: string }} seed
 * @property {string | null} webDistDir
 */

/**
 * @typedef {'merchant' | 'reviewer' | 'admin'} Role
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
 * @typedef {Object} AiClient
 * @property {(file: Buffer, filename: string, expectedDocType: DocType) => Promise<Extraction & { meta: AiMeta }>} extract
 * @property {(nameA: string, nameB: string, entityType: EntityType) => Promise<NameJudgment & { meta: AiMeta }>} judgeNames
 * @property {(firstName: string, status: Status, actionItems: ActionItem[]) => Promise<DraftMessage & { meta: AiMeta }>} draftMessage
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
 * @typedef {Object} StoredDoc
 * @property {DocType} docType
 * @property {string} filename
 * @property {Buffer} buffer
 */

/**
 * @typedef {'intake' | 'completeness' | 'format' | 'document_reading' | 'cross_checks' | 'name_judgment' | 'decision' | 'merchant_message'} Stage
 */

/**
 * @typedef {'checking' | 'approved' | 'confirming' | 'action_needed' | 'under_review' | 'rejected'} MerchantState
 */

/**
 * @typedef {Object} RunRow
 * @property {string} id
 * @property {string} merchant_id
 * @property {number} run_number
 * @property {'running' | 'APPROVED' | 'PENDING' | 'REJECTED' | 'error'} status
 * @property {'LOW' | 'MEDIUM' | 'HIGH' | null} risk
 * @property {string | null} summary
 * @property {boolean} ai_assisted
 * @property {boolean} needs_confirmation
 * @property {boolean} has_fraud_signal
 * @property {ActionItem[]} action_items
 * @property {string | null} confirmed_by
 * @property {Date | null} confirmed_at
 * @property {'APPROVED' | 'PENDING' | 'REJECTED' | null} override_status
 * @property {string | null} override_reason
 * @property {string | null} overridden_by
 * @property {MerchantForm} submission_snapshot
 * @property {Date} started_at
 * @property {Date | null} finished_at
 */

/**
 * @typedef {Object} MerchantRow
 * @property {string} id
 * @property {string} user_id
 * @property {string} legal_name
 * @property {string | null} trade_name
 * @property {string} entity_type
 * @property {string} state
 * @property {string} pan_masked
 * @property {string | null} latest_run_id
 * @property {Date | null} activated_at
 * @property {Date} created_at
 */
