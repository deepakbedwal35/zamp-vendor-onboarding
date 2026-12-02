// HTTP client for the Python AI service, with Zod validation of everything it returns.
// The API trusts nothing that crosses a network boundary, the AI service included.
import { z } from 'zod';

/**
 * @typedef {import('@ap/rules').ActionItem} ActionItem
 * @typedef {import('@ap/rules').DraftMessage} DraftMessage
 * @typedef {import('@ap/rules').NameJudgment} NameJudgment
 * @typedef {import('@ap/rules').Status} Status
 * @typedef {import('../types.js').AiClient} AiClient
 * @typedef {import('../types.js').AiMeta} AiMeta
 * @typedef {import('../types.js').RawExtraction} RawExtraction
 */

/** Any failure talking to the AI service. The pipeline turns it into "a human must read this", never a crash. */
export class AiUnavailableError extends Error {}

const meta = z
  .object({
    model: z.string(),
    prompt_version: z.number().int(),
    latency_ms: z.number(),
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
  })
  .transform((m) => ({
    model: m.model,
    promptVersion: m.prompt_version,
    latencyMs: m.latency_ms,
    inputTokens: m.input_tokens,
    outputTokens: m.output_tokens,
  }));

/**
 * Where on the page a value was read from, so a reviewer can check it against the PDF.
 *
 * Every member is nullish rather than merely optional: the AI service is Python, and
 * Pydantic serialises an absent value as an explicit null rather than omitting the
 * key. A schema that only allowed omission would reject every real response.
 */
const provenance = z
  .object({
    page: z.number().int().positive().max(100).nullish(),
    snippet: z.string().max(300).nullish(),
    source: z.enum(['text_layer', 'ocr', 'inferred']).nullish(),
  })
  .nullish();

/** Values arrive as strings: the rules parse amounts and dates, so the model never has to. */
const field = z.object({
  value: z.string().max(500).nullable(),
  confidence: z.number().min(0).max(1),
  provenance,
});

const lineItem = z.object({
  description: field.nullish(),
  quantity: field.nullish(),
  unitPrice: field.nullish(),
  amount: field.nullish(),
  taxRate: field.nullish(),
  taxInclusive: z
    .object({ value: z.boolean().nullable(), confidence: z.number().min(0).max(1) })
    .nullish(),
});

export const extractResponse = z.object({
  is_scanned: z.boolean(),
  hidden_text: z.object({
    found: z.boolean(),
    reasons: z.array(z.string().max(200)).max(10),
    snippets: z.array(z.string().max(500)).max(5),
  }),
  fields: z.record(z.string().max(60), field),
  // Capped: a document claiming thousands of lines is a malformed or hostile input,
  // not an invoice, and must not be allowed to exhaust memory downstream.
  line_items: z.array(lineItem).max(200).default([]),
  meta,
});

export const judgeResponse = z.object({
  verdict: z.enum(['same_entity', 'different_entity', 'unsure']),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().max(1000),
  meta,
});

export const draftResponse = z.object({
  subject: z.string().max(300),
  body: z.string().max(5000),
  covered_action_ids: z.array(z.string().max(60)).max(30),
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
   * Read one invoice PDF.
   * @param {Buffer} file
   * @param {string} filename
   * @returns {Promise<RawExtraction & { meta: AiMeta }>}
   */
  async extract(file, filename) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file)], { type: 'application/pdf' }), filename);
    const r = await this.call('/extract', form, extractResponse, false);
    return {
      isScanned: r.is_scanned,
      hiddenText: r.hidden_text,
      fields: r.fields,
      lineItems: r.line_items,
      meta: r.meta,
    };
  }

  /**
   * Ask whether two differently-written vendor names are the same business.
   * @param {string} nameA
   * @param {string} nameB
   * @param {string[]} [alsoTry]
   * @returns {Promise<NameJudgment & { meta: AiMeta }>}
   */
  async judgeNames(nameA, nameB, alsoTry = []) {
    const r = await this.call(
      '/judge/vendor-name',
      JSON.stringify({ name_a: nameA, name_b: nameB, also_known_as: alsoTry }),
      judgeResponse,
    );
    return { verdict: r.verdict, confidence: r.confidence, reasoning: r.reasoning, meta: r.meta };
  }

  /**
   * Draft the vendor query. Verified by code before anything can be sent.
   * @param {{ vendorName: string, invoiceNumber: string | null, status: Status, actionItems: ActionItem[] }} input
   * @returns {Promise<DraftMessage & { meta: AiMeta }>}
   */
  async draftMessage(input) {
    const r = await this.call(
      '/draft-message',
      JSON.stringify({
        vendor_name: input.vendorName,
        invoice_number: input.invoiceNumber,
        status: input.status,
        action_items: input.actionItems,
      }),
      draftResponse,
    );
    return { subject: r.subject, body: r.body, coveredActionIds: r.covered_action_ids, meta: r.meta };
  }
}
