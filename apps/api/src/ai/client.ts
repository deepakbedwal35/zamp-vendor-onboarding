import type { ActionItem, DocType, DraftMessage, EntityType, Extraction, NameJudgment, Status } from '@onboard/rules';
import { z } from 'zod';

/** Metadata the AI service attaches to every answer (contracts §1). Logged in ai_calls. */
export interface AiMeta {
  model: string;
  promptVersion: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
}

export interface AiClient {
  extract(file: Buffer, filename: string, expectedDocType: DocType): Promise<Extraction & { meta: AiMeta }>;
  judgeNames(nameA: string, nameB: string, entityType: EntityType): Promise<NameJudgment & { meta: AiMeta }>;
  draftMessage(firstName: string, status: Status, actionItems: ActionItem[]): Promise<DraftMessage & { meta: AiMeta }>;
}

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

// We validate the AI service's answers too: the API trusts nothing that crosses a network boundary.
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

export class HttpAiClient implements AiClient {
  constructor(private readonly opts: { url: string; token: string; timeoutMs: number }) {}

  private async call<T extends z.ZodTypeAny>(path: string, body: BodyInit, schema: T, json = true): Promise<z.output<T>> {
    let res: Response;
    try {
      res = await fetch(new URL(path, this.opts.url), {
        method: 'POST',
        headers: { 'X-Internal-Token': this.opts.token, ...(json ? { 'Content-Type': 'application/json' } : {}) },
        body,
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      });
    } catch (err) {
      throw new AiUnavailableError(`AI service unreachable: ${(err as Error).message}`);
    }
    if (!res.ok) throw new AiUnavailableError(`AI service returned ${res.status}`);
    const parsed = schema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new AiUnavailableError('AI service returned an unexpected response shape');
    return parsed.data;
  }

  async extract(file: Buffer, filename: string, expectedDocType: DocType) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file)], { type: 'application/pdf' }), filename);
    form.append('expected_doc_type', expectedDocType);
    const r = await this.call('/extract', form, extractResponse, false);
    return { docTypeDetected: r.doc_type_detected, isScanned: r.is_scanned, hiddenText: r.hidden_text, fields: r.fields, meta: r.meta };
  }

  async judgeNames(nameA: string, nameB: string, entityType: EntityType) {
    const r = await this.call('/judge/name-match', JSON.stringify({ name_a: nameA, name_b: nameB, entity_type: entityType }), judgeResponse);
    return { verdict: r.verdict, confidence: r.confidence, reasoning: r.reasoning, meta: r.meta };
  }

  async draftMessage(firstName: string, status: Status, actionItems: ActionItem[]) {
    const r = await this.call('/draft-message', JSON.stringify({ merchant_first_name: firstName, status, action_items: actionItems }), draftResponse);
    return { subject: r.subject, body: r.body, coveredActionIds: r.covered_action_ids, meta: r.meta };
  }
}
