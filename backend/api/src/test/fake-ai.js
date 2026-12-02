// Scripted in-memory AI client for offline API tests (used by test/harness.js).
//
// Lets every API test run with no key, no network and no variability, while still
// exercising the real normalisation, rules and pipeline. The model is the only thing
// faked; everything downstream of it is the production code path.
import { AiUnavailableError } from '../clients/ai.js';

/**
 * @typedef {import('@ap/rules').ActionItem} ActionItem
 * @typedef {import('@ap/rules').Status} Status
 * @typedef {import('../types.js').AiClient} AiClient
 * @typedef {import('../types.js').AiMeta} AiMeta
 * @typedef {import('../types.js').RawExtraction} RawExtraction
 */

/** @type {AiMeta} */
const meta = { model: 'fake', promptVersion: 1, latencyMs: 1, inputTokens: 0, outputTokens: 0 };

/**
 * A scripted stand-in for the AI service. Test PDFs carry a marker line
 * ("% scenario:split-po"); the reading comes from `documents[scenario]`.
 * @implements {AiClient}
 */
export class FakeAi {
  /** The service is unreachable: the pipeline must still produce a decision. */
  down = false;
  /** An unexpected error, as a bug would throw. The queue should retry the run. */
  crash = false;
  /** Produce a draft that breaks the safety rules, so the template fallback is exercised. */
  unsafeDrafts = false;
  /** @type {Record<string, RawExtraction>} */
  documents = {};
  /** @type {Record<string, { verdict: 'same_entity' | 'different_entity' | 'unsure', confidence: number }>} */
  names = {};
  /** @type {string[]} */
  calls = [];

  /**
   * @param {Buffer} file
   * @param {string} _filename
   * @returns {Promise<RawExtraction & { meta: AiMeta }>}
   */
  async extract(file, _filename) {
    const scenario = /% scenario:(\S+)/.exec(file.toString('latin1'))?.[1] ?? 'unknown';
    this.calls.push(`extract:${scenario}`);
    if (this.crash) throw new Error('unexpected failure (simulated bug)');
    if (this.down) throw new AiUnavailableError('fake AI is down');
    const e = this.documents[scenario];
    if (!e) throw new AiUnavailableError(`no scripted reading for ${scenario}`);
    return { ...e, meta };
  }

  /**
   * @param {string} nameA
   * @param {string} nameB
   * @param {string[]} [_alsoTry]
   */
  async judgeNames(nameA, nameB, _alsoTry) {
    this.calls.push(`judge:${nameA}`);
    if (this.down) throw new AiUnavailableError('fake AI is down');
    const scripted = this.names[`${nameA}|${nameB}`]
      ?? this.names[nameA]
      ?? { verdict: /** @type {const} */ ('unsure'), confidence: 0.5 };
    return { ...scripted, reasoning: `Scripted verdict for "${nameA}" vs "${nameB}".`, meta };
  }

  /**
   * @param {{ vendorName: string, invoiceNumber: string | null, status: Status, actionItems: ActionItem[] }} input
   */
  async draftMessage(input) {
    this.calls.push('draft');
    if (this.down) throw new AiUnavailableError('fake AI is down');
    const intro = this.unsafeDrafts ? 'Good news, payment has been released! ' : '';
    const body =
      `Dear ${input.vendorName},\n\n${intro}Thank you for sending invoice ${input.invoiceNumber ?? ''}. `
      + 'Before we can process it for payment, please take care of the following:\n\n'
      + input.actionItems.map((a) => `- ${a.text}`).join('\n')
      + '\n\nOnce we have this, the invoice will continue through our normal process. '
      + 'If anything is unclear, simply reply to this message and our accounts payable team will help.\n\nAccounts Payable';
    return {
      subject: `About invoice ${input.invoiceNumber ?? ''}`,
      body,
      coveredActionIds: input.actionItems.map((a) => a.id),
      meta,
    };
  }
}

/**
 * Build a raw reading in the shape the real AI service returns: string values with
 * a confidence and provenance, never parsed numbers.
 * @param {Record<string, string | null>} values
 * @param {{ isScanned?: boolean, confidence?: number, hiddenText?: RawExtraction['hiddenText'], lineItems?: Array<Record<string, string | number | null>>, lowConfidence?: Record<string, number> }} [opts]
 * @returns {RawExtraction}
 */
export function reading(values, opts = {}) {
  const base = opts.confidence ?? 0.96;
  /** @param {string} key @param {string | null} v */
  const field = (key, v) => ({
    value: v,
    confidence: v === null ? 0 : (opts.lowConfidence?.[key] ?? base),
    provenance: { page: 1, snippet: v ?? undefined, source: /** @type {const} */ (opts.isScanned ? 'ocr' : 'text_layer') },
  });
  return {
    isScanned: opts.isScanned ?? false,
    hiddenText: opts.hiddenText ?? { found: false, reasons: [], snippets: [] },
    fields: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, field(k, v)])),
    lineItems: (opts.lineItems ?? []).map((row) =>
      Object.fromEntries(Object.entries(row).map(([k, v]) => [k, field(k, v === null ? null : String(v))])),
    ),
  };
}
