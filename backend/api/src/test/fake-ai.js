// Scripted in-memory AI client for offline API tests (used by test/harness.js).
import { AiUnavailableError } from '../clients/ai.js';

/**
 * @typedef {import('@onboard/rules').ActionItem} ActionItem
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('@onboard/rules').EntityType} EntityType
 * @typedef {import('@onboard/rules').Extraction} Extraction
 * @typedef {import('@onboard/rules').Status} Status
 * @typedef {import('../types.js').AiClient} AiClient
 * @typedef {import('../types.js').AiMeta} AiMeta
 */

/** @type {AiMeta} */
const meta = { model: 'fake', promptVersion: 1, latencyMs: 1, inputTokens: 0, outputTokens: 0 };

/**
 * A scripted stand-in for the AI service, so API tests are fast, repeatable and need no key.
 * Test PDFs carry a marker line ("% scenario:E2"); extraction answers come from `documents[scenario][docType]`.
 * @implements {AiClient}
 */
export class FakeAi {
  down = false;
  /** Throw an unexpected (non-AI) error, like a bug would. The queue should retry the run. */
  crash = false;
  unsafeDrafts = false;
  /** @type {Record<string, Partial<Record<DocType, Extraction>>>} */
  documents = {};
  /** @type {Record<string, { verdict: 'same_entity' | 'different_entity' | 'individual_person' | 'unsure', confidence: number }>} */
  names = {};
  /** @type {string[]} */
  calls = [];

  /**
   * @param {Buffer} file
   * @param {string} _filename
   * @param {DocType} docType
   */
  async extract(file, _filename, docType) {
    this.calls.push(`extract:${docType}`);
    if (this.crash) throw new Error('unexpected failure (simulated bug)');
    if (this.down) throw new AiUnavailableError('fake AI is down');
    const scenario = /% scenario:(\S+)/.exec(file.toString('latin1'))?.[1] ?? 'unknown';
    const e = this.documents[scenario]?.[docType];
    if (!e) throw new AiUnavailableError(`no scripted extraction for ${scenario}/${docType}`);
    return { ...e, meta };
  }

  /**
   * @param {string} nameA
   * @param {string} nameB
   * @param {EntityType} _entityType
   */
  async judgeNames(nameA, nameB, _entityType) {
    this.calls.push(`judge:${nameB}`);
    if (this.down) throw new AiUnavailableError('fake AI is down');
    const scripted = this.names[`${nameA}|${nameB}`] ?? this.names[nameB] ?? { verdict: /** @type {const} */ ('unsure'), confidence: 0.5 };
    return { ...scripted, reasoning: `Scripted verdict for "${nameA}" vs "${nameB}".`, meta };
  }

  /**
   * @param {string} firstName
   * @param {Status} status
   * @param {ActionItem[]} actionItems
   */
  async draftMessage(firstName, status, actionItems) {
    this.calls.push('draft');
    if (this.down) throw new AiUnavailableError('fake AI is down');
    const intro = this.unsafeDrafts ? 'Good news, your account is approved! ' : '';
    const body =
      `Dear ${firstName},\n\n${intro}Thank you for applying to Payvora. Before we can continue with your application, please take care of the following:\n\n` +
      actionItems.map((a) => `- ${a.text}`).join('\n') +
      '\n\nOnce you have done this, resubmit your application from your Payvora account. If anything is unclear, simply reply to this message and our onboarding team will help you.\n\nPayvora Onboarding Team';
    return { subject: 'Next steps for your Payvora application', body, coveredActionIds: actionItems.map((a) => a.id), meta };
  }
}

/**
 * @param {DocType} docType
 * @param {Record<string, string | null>} values
 * @param {Partial<Extraction>} [overrides]
 * @returns {Extraction}
 */
export function extraction(docType, values, overrides = {}) {
  return {
    docTypeDetected: docType,
    isScanned: false,
    hiddenText: { found: false, reasons: [], snippets: [] },
    fields: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v, confidence: v === null ? 0 : 0.96 }])),
    ...overrides,
  };
}
