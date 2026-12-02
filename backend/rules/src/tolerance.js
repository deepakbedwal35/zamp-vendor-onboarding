// Compares a matched invoice against its purchase order: currency, PO state, and the
// banded amount tolerance. This is where the money decision is actually made.
import { fail, pass, warn } from './check.js';
import { formatMinor, formatPercent, variance } from './money.js';
import { poBalanceMinor } from './matching.js';
import { POLICY, toleranceFloorMinor } from './policy.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Invoice} Invoice
 * @typedef {import('./types.js').MatchResult} MatchResult
 * @typedef {import('./types.js').PurchaseOrder} PurchaseOrder
 */

/**
 * Did we find a PO at all, and is it the right kind of answer?
 * @param {MatchResult} match
 * @returns {Check}
 */
export function checkPoMatch(match) {
  const id = 'match.po';
  const label = 'Purchase order match';
  const evidence = {
    basis: match.basis,
    candidates: match.candidates.map((c) => ({
      poNumber: c.po.poNumber,
      score: Number(c.score.toFixed(3)),
      components: c.components,
      reasons: c.reasons,
    })),
  };

  switch (match.basis) {
    case 'po_reference':
      return pass(id, label,
        `Matched to PO ${/** @type {PurchaseOrder} */ (match.matched).poNumber} on the reference printed on the invoice.`,
        { evidence });
    case 'vendor_and_amount':
      return warn(id, label,
        `The invoice quotes no usable PO reference. It was matched to PO ${/** @type {PurchaseOrder} */ (match.matched).poNumber} on vendor name and amount alone (score ${match.candidates[0].score.toFixed(2)}, next best ${match.candidates[1] ? match.candidates[1].score.toFixed(2) : 'none'}).`,
        'Confirm this is the right purchase order before approving.',
        { evidence });
    case 'ambiguous':
      return fail(id, label, 'fixable',
        `${match.candidates.length} purchase orders fit this invoice and none is clearly best (top score ${match.candidates[0].score.toFixed(2)}).`,
        'Please tell us which purchase order this invoice is against.',
        {
          evidence,
          counterfactual: {
            text: 'would resolve if the invoice quoted its PO number',
            field: 'poReference',
          },
        });
    case 'none':
    default:
      return fail(id, label, 'fixable',
        'No open purchase order for this vendor fits this invoice.',
        'Please quote the purchase order number this invoice is raised against.',
        {
          evidence,
          counterfactual: {
            text: 'would resolve if the invoice quoted an open PO number for this vendor',
            field: 'poReference',
          },
        });
  }
}

/**
 * Is the invoice in the same currency as the PO?
 *
 * Never converts. Applying an FX rate the business has not agreed would silently
 * change the amount being approved, so a mismatch always goes to a human.
 *
 * @param {Invoice} invoice
 * @param {PurchaseOrder} po
 * @returns {Check}
 */
export function checkCurrency(invoice, po) {
  const id = 'match.currency';
  const label = 'Currency';
  if (!invoice.currency) {
    return fail(id, label, 'fixable',
      'The invoice does not state a currency that could be read with confidence.',
      'Please resend the invoice stating the currency explicitly.',
      { aiAssisted: true, evidence: { poCurrency: po.currency } });
  }
  if (invoice.currency === po.currency) {
    return pass(id, label, `Both the invoice and PO ${po.poNumber} are in ${po.currency}.`,
      { evidence: { currency: po.currency } });
  }
  return fail(id, label, 'fixable',
    `The invoice is in ${invoice.currency} but PO ${po.poNumber} was raised in ${po.currency}. No exchange rate is applied automatically, because that would change the amount being approved.`,
    `Please confirm the agreed exchange rate, or resend the invoice in ${po.currency}.`,
    {
      evidence: { invoiceCurrency: invoice.currency, poCurrency: po.currency },
      counterfactual: {
        text: `would pass if the invoice were raised in ${po.currency}`,
        field: 'currency',
      },
    });
}

/**
 * Is the PO still in a state that can be invoiced against?
 * @param {PurchaseOrder} po
 * @returns {Check}
 */
export function checkPoOpen(po) {
  const id = 'match.po_state';
  const label = 'Purchase order is open';
  if (po.status === 'open') {
    return pass(id, label, `PO ${po.poNumber} is open.`, { evidence: { status: po.status } });
  }
  if (po.status === 'cancelled') {
    return fail(id, label, 'critical',
      `PO ${po.poNumber} was cancelled. Nothing can be paid against it.`,
      'This purchase order was cancelled. Please contact procurement before invoicing.',
      { fraudSignal: true, evidence: { status: po.status } });
  }
  return fail(id, label, 'fixable',
    `PO ${po.poNumber} is closed: it has already been fully invoiced.`,
    'This purchase order is fully invoiced. Please confirm what this invoice is for.',
    { evidence: { status: po.status, invoicedMinor: po.invoicedMinor, amountMinor: po.amountMinor } });
}

/**
 * The banded amount tolerance, measured against the PO's remaining balance.
 *
 * Three outcomes, so the process can distinguish "near enough to pay" from
 * "someone should look" from "this cannot be right":
 *   - at or under 2% (or the small absolute floor) -> pass
 *   - 2% to 5%                                     -> warn, a human decides
 *   - over 5%, or over the PO's remaining balance  -> fail
 *
 * @param {Invoice} invoice
 * @param {PurchaseOrder} po
 * @returns {Check}
 */
export function checkAmountTolerance(invoice, po) {
  const id = 'match.amount';
  const label = 'Amount against PO';
  const cur = po.currency;
  const total = invoice.totalMinor;

  if (total === null) {
    return fail(id, label, 'fixable', 'No invoice total could be read, so it cannot be compared to the PO.',
      'Please resend the invoice with a clearly stated total.', { aiAssisted: true });
  }

  const balance = poBalanceMinor(po);
  const partial = po.invoicedMinor > 0;
  const overBy = total - balance;
  const v = variance(total, balance);
  const floor = toleranceFloorMinor(cur);
  const withinFloor = Math.abs(overBy) <= floor;

  const evidence = {
    totalMinor: total,
    poAmountMinor: po.amountMinor,
    poInvoicedMinor: po.invoicedMinor,
    poBalanceMinor: balance,
    varianceFraction: v,
    toleranceFloorMinor: floor,
    isPartialDraw: partial,
  };
  const history = partial
    ? ` PO ${po.poNumber} is ${formatMinor(po.amountMinor, cur)} in total, of which ${formatMinor(po.invoicedMinor, cur)} has already been invoiced, leaving ${formatMinor(balance, cur)}.`
    : '';

  // Overspend is the one case that is a hard stop: paying it would exceed what was approved.
  if (overBy > 0 && !withinFloor && (v === null || v > POLICY.tolerance.review)) {
    const severity = partial ? 'fixable' : 'critical';
    return fail(id, label, severity,
      `The invoice total ${formatMinor(total, cur)} exceeds the purchase order's remaining balance by ${formatMinor(overBy, cur)} (${formatPercent(v)}).${history}`,
      `This invoice is ${formatMinor(overBy, cur)} more than the purchase order allows. Please send a corrected invoice, or ask procurement to raise the purchase order.`,
      {
        evidence,
        ...(partial ? {} : { fraudSignal: true }),
        counterfactual: {
          text: `would pass if the total were ${formatMinor(overBy, cur)} lower, at ${formatMinor(balance, cur)} or below`,
          field: 'totalMinor',
          deltaMinor: -overBy,
        },
      });
  }

  if (withinFloor || (v !== null && v <= POLICY.tolerance.autoApprove)) {
    return pass(id, label,
      `The invoice total ${formatMinor(total, cur)} is within ${formatPercent(v)} of the ${partial ? 'remaining balance' : 'PO amount'} ${formatMinor(balance, cur)}, inside the ${formatPercent(POLICY.tolerance.autoApprove)} tolerance.${history}`,
      { evidence });
  }

  if (v !== null && v <= POLICY.tolerance.review) {
    const direction = overBy > 0 ? 'above' : 'below';
    const headroom = Math.abs(total - Math.round(balance * (1 + (overBy > 0 ? POLICY.tolerance.autoApprove : -POLICY.tolerance.autoApprove))));
    return warn(id, label,
      `The invoice total ${formatMinor(total, cur)} is ${formatPercent(v)} ${direction} the ${partial ? 'remaining balance' : 'PO amount'} ${formatMinor(balance, cur)} — outside the ${formatPercent(POLICY.tolerance.autoApprove)} auto-approve tolerance but inside the ${formatPercent(POLICY.tolerance.review)} review band.${history}`,
      'A reviewer should confirm this variance before the invoice is paid.',
      {
        evidence,
        counterfactual: {
          text: `would auto-approve if the total were ${formatMinor(headroom, cur)} ${overBy > 0 ? 'lower' : 'higher'}`,
          field: 'totalMinor',
          deltaMinor: overBy > 0 ? -headroom : headroom,
        },
      });
  }

  // Underspend beyond the review band. Whether that is routine depends entirely on
  // whether the PO was raised to be invoiced in parts.
  const shortBy = Math.abs(overBy);
  const shortfallEvidence = { ...evidence, shortfallMinor: shortBy, allowPartial: Boolean(po.allowPartial) };

  if (po.allowPartial) {
    // A PO raised for staged or recurring billing is *expected* to be invoiced below
    // its balance. Warning on every instalment would make the normal case noisy and
    // train reviewers to click past the one that matters.
    return pass(id, label,
      `The invoice total ${formatMinor(total, cur)} is a part invoice against ${formatMinor(balance, cur)} remaining, which PO ${po.poNumber} is set up to allow.${history}`,
      { evidence: shortfallEvidence });
  }
  return warn(id, label,
    `The invoice total ${formatMinor(total, cur)} is ${formatPercent(v)} below the ${partial ? 'remaining balance' : 'PO amount'} ${formatMinor(balance, cur)}, a shortfall of ${formatMinor(shortBy, cur)}. PO ${po.poNumber} is not marked as allowing part invoicing, so this is either a part delivery nobody recorded or the wrong purchase order.${history}`,
    'Confirm with procurement whether this purchase order may be invoiced in parts.',
    { evidence: shortfallEvidence });
}

/**
 * Would approving this invoice take the PO past its approved total?
 * Reported separately from the tolerance band so the split-PO story is explicit
 * in the audit trail rather than buried in a variance percentage.
 * @param {Invoice} invoice
 * @param {PurchaseOrder} po
 * @returns {Check}
 */
export function checkCumulativeDraw(invoice, po) {
  const id = 'match.cumulative';
  const label = 'Cumulative draw on the PO';
  const cur = po.currency;
  const total = invoice.totalMinor;
  if (total === null || po.invoicedMinor === 0) {
    return pass(id, label,
      po.invoicedMinor === 0
        ? `This is the first invoice against PO ${po.poNumber}.`
        : 'Not applicable: no invoice total was read.',
      { evidence: { poInvoicedMinor: po.invoicedMinor } });
  }
  const cumulative = po.invoicedMinor + total;
  const allowance = Math.round(po.amountMinor * (1 + POLICY.tolerance.autoApprove)) + toleranceFloorMinor(cur);
  const evidence = {
    priorInvoicedMinor: po.invoicedMinor,
    thisInvoiceMinor: total,
    cumulativeMinor: cumulative,
    poAmountMinor: po.amountMinor,
    allowanceMinor: allowance,
  };
  if (cumulative <= allowance) {
    return pass(id, label,
      `With this invoice, PO ${po.poNumber} would be invoiced ${formatMinor(cumulative, cur)} of ${formatMinor(po.amountMinor, cur)} — the third of three draws stays inside the approved amount.`,
      { evidence });
  }
  const excess = cumulative - allowance;
  return fail(id, label, 'fixable',
    `This is invoice ${formatMinor(total, cur)} against PO ${po.poNumber}, which has already been invoiced ${formatMinor(po.invoicedMinor, cur)}. Together that is ${formatMinor(cumulative, cur)} against an approved ${formatMinor(po.amountMinor, cur)} — ${formatMinor(excess, cur)} too much.`,
    `Accepting this invoice would take the purchase order ${formatMinor(excess, cur)} over its approved amount. Please confirm the amount, or ask procurement to increase the purchase order.`,
    {
      evidence,
      counterfactual: {
        text: `would pass if this invoice were ${formatMinor(excess, cur)} lower, at ${formatMinor(total - excess, cur)} or below`,
        field: 'totalMinor',
        deltaMinor: -excess,
      },
    });
}
