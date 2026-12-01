import type { ActionItem, DocType, EntityType, Extraction, Status } from '@onboard/rules';
import { AiUnavailableError, type AiClient, type AiMeta } from '../ai/client';

const meta: AiMeta = { model: 'fake', promptVersion: 1, latencyMs: 1, inputTokens: 0, outputTokens: 0 };

/**
 * A scripted stand-in for the AI service, so API tests are fast, repeatable and need no key.
 * Test PDFs carry a marker line ("% scenario:E2"); extraction answers come from `documents[scenario][docType]`.
 */
export class FakeAi implements AiClient {
  down = false;
  /** Throw an unexpected (non-AI) error, like a bug would. The queue should retry the run. */
  crash = false;
  unsafeDrafts = false;
  documents: Record<string, Partial<Record<DocType, Extraction>>> = {};
  names: Record<string, { verdict: 'same_entity' | 'different_entity' | 'individual_person' | 'unsure'; confidence: number }> = {};
  calls: string[] = [];

  async extract(file: Buffer, _filename: string, docType: DocType) {
    this.calls.push(`extract:${docType}`);
    if (this.crash) throw new Error('unexpected failure (simulated bug)');
    if (this.down) throw new AiUnavailableError('fake AI is down');
    const scenario = /% scenario:(\S+)/.exec(file.toString('latin1'))?.[1] ?? 'unknown';
    const e = this.documents[scenario]?.[docType];
    if (!e) throw new AiUnavailableError(`no scripted extraction for ${scenario}/${docType}`);
    return { ...e, meta };
  }

  async judgeNames(nameA: string, nameB: string, _entityType: EntityType) {
    this.calls.push(`judge:${nameB}`);
    if (this.down) throw new AiUnavailableError('fake AI is down');
    const scripted = this.names[`${nameA}|${nameB}`] ?? this.names[nameB] ?? { verdict: 'unsure' as const, confidence: 0.5 };
    return { ...scripted, reasoning: `Scripted verdict for "${nameA}" vs "${nameB}".`, meta };
  }

  async draftMessage(firstName: string, status: Status, actionItems: ActionItem[]) {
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

export function extraction(docType: DocType, values: Record<string, string | null>, overrides: Partial<Extraction> = {}): Extraction {
  return {
    docTypeDetected: docType,
    isScanned: false,
    hiddenText: { found: false, reasons: [], snippets: [] },
    fields: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v, confidence: v === null ? 0 : 0.96 }])),
    ...overrides,
  };
}
