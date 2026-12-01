// HTTP client for the Python AI service with Zod response validation (used by server.js, worker.js, pipeline).
import { z } from 'zod';

/**
 * @typedef {import('@onboard/rules').ActionItem} ActionItem
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('@onboard/rules').DraftMessage} DraftMessage
 * @typedef {import('@onboard/rules').EntityType} EntityType
 * @typedef {import('@onboard/rules').Extraction} Extraction
 * @typedef {import('@onboard/rules').NameJudgment} NameJudgment
 * @typedef {import('@onboard/rules').Status} Status
 * @typedef {import('../types.js').AiClient} AiClient
 * @typedef {import('../types.js').AiMeta} AiMeta
 */

/** Any failure talking to the AI service. The pipeline turns it into "manual review needed", never a crash. */
export class AiUnavailableError extends Error {}

const meta = z
  .object({
    model: z.string(),
    prompt_version: z.number().int(),
    latency_ms: z.number(),
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
  })
  .transform((m) => ({ model: m.model, promptVersion: m.prompt_version, latencyMs: m.latency_ms, inputTokens: m.input_tokens, outputTokens: m.output_tokens }));

const field = z.object({ value: z.string().nullable(), confidence: z.number().min(0).max(1) });

// Validate the AI service's answers too: the API trusts nothing that crosses a network boundary.
const extractResponse = z.object({
  doc_type_detected: z.enum(['tax_certificate', 'bank_proof', 'other']),
  is_scanned: z.boolean(),
  hidden_text: z.object({
    found: z.boolean(),
    reasons: z.array(z.string()).max(10),
    snippets: z.array(z.string().max(500)).max(3),
  }),
  fields: z.record(z.string(), field),
  meta,
});

const judgeResponse = z.object({
  verdict: z.enum(['same_entity', 'different_entity', 'individual_person', 'unsure']),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().max(1000),
  meta,
});

const draftResponse = z.object({
  subject: z.string().max(300),
  body: z.string().max(5000),
  covered_action_ids: z.array(z.string()),
  meta,
});

/** @implements {AiClient} */
export class HttpAiClient {
  /** @param {{ url: string, token: string, timeoutMs: number }} opts */
  constructor(opts) {
    this.opts = opts;
  }

  /**
   * @private
   * @template {z.ZodTypeAny} T
   * @param {string} path
   * @param {BodyInit} body
   * @param {T} schema
   * @param {boolean} [json]
   * @returns {Promise<z.output<T>>}
   */
  async call(path, body, schema, json = true) {
    /** @type {Response} */
    let res;
    try {
      res = await fetch(new URL(path, this.opts.url), {
        method: 'POST',
        headers: { 'X-Internal-Token': this.opts.token, ...(json ? { 'Content-Type': 'application/json' } : {}) },
        body,
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      });
    } catch (err) {
      throw new AiUnavailableError(`AI service unreachable: ${/** @type {Error} */ (err).message}`);
    }
    if (!res.ok) throw new AiUnavailableError(`AI service returned ${res.status}`);
    const parsed = schema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new AiUnavailableError('AI service returned an unexpected response shape');
    return parsed.data;
  }

  /**
   * @param {Buffer} file
   * @param {string} filename
   * @param {DocType} expectedDocType
   * @returns {Promise<Extraction & { meta: AiMeta }>}
   */
  async extract(file, filename, expectedDocType) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file)], { type: 'application/pdf' }), filename);
    form.append('expected_doc_type', expectedDocType);
    const r = await this.call('/extract', form, extractResponse, false);
    return { docTypeDetected: r.doc_type_detected, isScanned: r.is_scanned, hiddenText: r.hidden_text, fields: r.fields, meta: r.meta };
  }

  /**
   * @param {string} nameA
   * @param {string} nameB
   * @param {EntityType} entityType
   * @returns {Promise<NameJudgment & { meta: AiMeta }>}
   */
  async judgeNames(nameA, nameB, entityType) {
    const r = await this.call('/judge/name-match', JSON.stringify({ name_a: nameA, name_b: nameB, entity_type: entityType }), judgeResponse);
    return { verdict: r.verdict, confidence: r.confidence, reasoning: r.reasoning, meta: r.meta };
  }

  /**
   * @param {string} firstName
   * @param {Status} status
   * @param {ActionItem[]} actionItems
   * @returns {Promise<DraftMessage & { meta: AiMeta }>}
   */
  async draftMessage(firstName, status, actionItems) {
    const r = await this.call('/draft-message', JSON.stringify({ merchant_first_name: firstName, status, action_items: actionItems }), draftResponse);
    return { subject: r.subject, body: r.body, coveredActionIds: r.covered_action_ids, meta: r.meta };
  }
}
