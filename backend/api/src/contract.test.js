// The contract between the Node API and the Python AI service.
//
// These fixtures are real responses, captured from the running AI service and
// committed. Every other test here uses a fake AI, which means a difference between
// what Python actually sends and what the Node schema accepts would otherwise pass
// every test and only fail in the running system.
//
// That is not hypothetical: it happened. Pydantic serialises an absent field as an
// explicit `null` rather than omitting the key, and the first Zod schema only allowed
// omission, so every live extraction was rejected as "an unexpected response shape"
// while all 235 tests stayed green.
//
// Regenerate the fixtures with the AI service running:
//   TOKEN=$(grep '^AI_INTERNAL_TOKEN=' .env | cut -d= -f2)
//   curl -s -X POST localhost:8000/extract -H "X-Internal-Token: $TOKEN" \
//     -F "file=@samples/pdfs/happy.pdf" > backend/api/src/test/fixtures/extract-response.json
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normaliseExtraction } from '@ap/rules';
import { extractResponse, draftResponse, judgeResponse } from './clients/ai.js';

/** @param {string} name */
const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`./test/fixtures/${name}.json`, import.meta.url), 'utf8'));

describe('the shapes the AI service really sends are the shapes we accept', () => {
  it('accepts a real /extract response', () => {
    const parsed = extractResponse.safeParse(fixture('extract-response'));
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.success).toBe(true);
  });

  it('accepts a real /extract response for a scan, where everything is null', () => {
    const parsed = extractResponse.safeParse(fixture('extract-response-scanned'));
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data?.is_scanned).toBe(true);
  });

  it('accepts a real /judge/vendor-name response', () => {
    const parsed = judgeResponse.safeParse(fixture('judge-response'));
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data?.verdict).toBe('same_entity');
  });

  it('accepts a real /draft-message response', () => {
    const parsed = draftResponse.safeParse(fixture('draft-response'));
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data?.covered_action_ids).toEqual(['match.amount']);
  });
});

describe('the rules can normalise what the AI service really sends', () => {
  it('turns a real response into a usable invoice', () => {
    const raw = extractResponse.parse(fixture('extract-response'));
    const { invoice, fieldMeta } = normaliseExtraction(
      /** @type {any} */ (raw.fields),
      /** @type {any} */ (raw.line_items),
    );
    expect(invoice.invoiceNumber).toBe('INV-2026-0042');
    expect(invoice.vendorName).toBe('Northwind Supplies Private Limited');
    expect(invoice.poReference).toBe('PO20260417');
    expect(invoice.currency).toBe('INR');
    // The amount is parsed from the printed string, in paise, by the rules.
    expect(invoice.totalMinor).toBe(23_600_000);
    expect(invoice.subtotalMinor).toBe(20_000_000);
    expect(invoice.taxMinor).toBe(3_600_000);
    expect(invoice.lineItems).toHaveLength(2);
    expect(invoice.lineItems[0].amountMinor).toBe(10_000_000);
    expect(fieldMeta.totalMinor.provenance?.page).toBe(1);
  });

  it('reads a real scan as nothing read, rather than as zeroes', () => {
    const raw = extractResponse.parse(fixture('extract-response-scanned'));
    const { invoice } = normaliseExtraction(
      /** @type {any} */ (raw.fields),
      /** @type {any} */ (raw.line_items),
    );
    expect(invoice.totalMinor).toBeNull();
    expect(invoice.vendorName).toBeNull();
    expect(invoice.lineItems).toEqual([]);
  });

  it('agrees with the rules on what the invoice adds up to', () => {
    const raw = extractResponse.parse(fixture('extract-response'));
    const { invoice } = normaliseExtraction(/** @type {any} */ (raw.fields), /** @type {any} */ (raw.line_items));
    const lineSum = invoice.lineItems.reduce((sum, l) => sum + (l.amountMinor ?? 0), 0);
    expect(lineSum).toBe(invoice.subtotalMinor);
    expect((invoice.subtotalMinor ?? 0) + (invoice.taxMinor ?? 0)).toBe(invoice.totalMinor);
  });
});
