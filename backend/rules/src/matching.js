// Finds the purchase order an invoice belongs to, and says why.
//
// Matching is the one genuinely hard judgment in the process, so it never returns a
// bare answer: it returns every plausible candidate with a score and the reasons
// behind that score. When no single candidate is clearly best the matcher says
// "ambiguous" and a human chooses, rather than the system picking the highest number.
import { normalisePoRef } from './normalize.js';
import { normaliseName } from './names.js';
import { POLICY } from './policy.js';
import { formatMinor, variance } from './money.js';

/**
 * @typedef {import('./types.js').Invoice} Invoice
 * @typedef {import('./types.js').MatchCandidate} MatchCandidate
 * @typedef {import('./types.js').MatchResult} MatchResult
 * @typedef {import('./types.js').PurchaseOrder} PurchaseOrder
 */

/**
 * How much each signal can contribute to a candidate's score. They sum to 1.
 *
 * A signal the invoice simply does not carry is *unavailable*, not failed: an
 * invoice that quotes no PO number must not be scored as though it quoted the
 * wrong one. Unavailable signals are dropped and the remaining weights are
 * renormalised, so a candidate is judged only on the evidence that exists.
 */
const WEIGHTS = Object.freeze({
  poReference: 0.45,
  vendorName: 0.25,
  amount: 0.2,
  currency: 0.05,
  open: 0.05,
});

/**
 * Weighted mean over the signals that were actually available.
 * @param {Record<string, number>} components
 * @param {string[]} unavailable
 * @returns {number}
 */
function weightedScore(components, unavailable) {
  const keys = Object.keys(WEIGHTS).filter((k) => !unavailable.includes(k));
  const total = keys.reduce((sum, k) => sum + WEIGHTS[/** @type {keyof typeof WEIGHTS} */ (k)], 0);
  if (total === 0) return 0;
  const weighted = keys.reduce(
    (sum, k) => sum + WEIGHTS[/** @type {keyof typeof WEIGHTS} */ (k)] * (components[k] ?? 0),
    0,
  );
  return weighted / total;
}

/**
 * Remaining amount a PO can still absorb. Negative is impossible by construction,
 * but clamped so a data error cannot produce a nonsense score.
 * @param {PurchaseOrder} po
 * @returns {number}
 */
export function poBalanceMinor(po) {
  return Math.max(0, po.amountMinor - po.invoicedMinor);
}

/**
 * Token overlap between two names, after normalisation. Used only as a matching
 * *signal*; whether two differently-written names are the same vendor is decided
 * later, by the rules, with an AI judgment where needed.
 * @param {string | null} a
 * @param {string | null} b
 * @returns {number} 0..1
 */
export function nameSimilarity(a, b) {
  if (!a || !b) return 0;
  const ta = new Set(normaliseName(a).split(' ').filter(Boolean));
  const tb = new Set(normaliseName(b).split(' ').filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  // Dice coefficient: rewards overlap without punishing one name for being longer.
  return (2 * shared) / (ta.size + tb.size);
}

/**
 * How well the invoice total fits what this PO can still absorb.
 * Scored against the *balance*, not the original PO amount, so the second invoice
 * against a part-consumed PO scores correctly instead of looking far too small.
 * @param {number | null} totalMinor
 * @param {PurchaseOrder} po
 * @returns {{ score: number, variance: number | null, against: 'balance' | 'full' }}
 */
export function amountFit(totalMinor, po) {
  if (totalMinor === null) return { score: 0, variance: null, against: 'balance' };
  const balance = poBalanceMinor(po);
  const vsBalance = variance(totalMinor, balance);
  const vsFull = variance(totalMinor, po.amountMinor);
  const best = pickCloser(vsBalance, vsFull);
  const v = best.value;
  if (v === null) return { score: 0, variance: null, against: best.against };
  // Full marks inside the auto-approve band, tapering to zero at 4x the review band.
  const ceiling = POLICY.tolerance.review * 4;
  const score = v <= POLICY.tolerance.autoApprove ? 1 : Math.max(0, 1 - (v - POLICY.tolerance.autoApprove) / ceiling);
  return { score, variance: v, against: best.against };
}

/**
 * @param {number | null} vsBalance
 * @param {number | null} vsFull
 * @returns {{ value: number | null, against: 'balance' | 'full' }}
 */
function pickCloser(vsBalance, vsFull) {
  if (vsBalance === null) return { value: vsFull, against: 'full' };
  if (vsFull === null) return { value: vsBalance, against: 'balance' };
  return vsBalance <= vsFull ? { value: vsBalance, against: 'balance' } : { value: vsFull, against: 'full' };
}

/**
 * Score one PO as a candidate for this invoice.
 * @param {Invoice} invoice
 * @param {PurchaseOrder} po
 * @returns {MatchCandidate}
 */
export function scoreCandidate(invoice, po) {
  /** @type {string[]} */
  const reasons = [];
  /** @type {Record<string, number>} */
  const components = {};
  /** Signals this invoice carries no evidence for, either way. */
  const unavailable = [];

  const invoiceRef = invoice.poReference;
  const poRef = normalisePoRef(po.poNumber);
  const refExact = Boolean(invoiceRef && poRef && invoiceRef === poRef);
  // A reference that contains the PO number (e.g. "OUR REF PO20260417") still counts,
  // but scores lower than an exact match because it could be coincidence.
  const refPartial = !refExact && Boolean(invoiceRef && poRef && (invoiceRef.includes(poRef) || poRef.includes(invoiceRef)));
  components.poReference = refExact ? 1 : refPartial ? 0.6 : 0;
  if (refExact) reasons.push(`The invoice quotes PO ${po.poNumber} exactly.`);
  else if (refPartial) reasons.push(`The invoice's reference "${invoiceRef}" contains PO ${po.poNumber}.`);
  else if (invoiceRef) reasons.push(`The invoice quotes "${invoiceRef}", which is not PO ${po.poNumber}.`);
  else {
    unavailable.push('poReference');
    reasons.push('The invoice quotes no PO reference, so this candidate is judged on the other signals alone.');
  }

  const nameScore = nameSimilarity(invoice.vendorName, po.vendorName);
  components.vendorName = nameScore;
  reasons.push(
    nameScore === 1
      ? `The vendor name matches ${po.vendorName} exactly.`
      : nameScore > 0
        ? `The vendor name partly matches ${po.vendorName} (${Math.round(nameScore * 100)}% of words in common).`
        : `The vendor name does not resemble ${po.vendorName}.`,
  );

  const fit = amountFit(invoice.totalMinor, po);
  components.amount = fit.score;
  if (fit.variance === null) {
    unavailable.push('amount');
    reasons.push('The invoice total could not be compared: no total was read.');
  } else {
    const against = fit.against === 'balance' ? 'remaining balance' : 'full PO amount';
    reasons.push(
      `The total ${formatMinor(invoice.totalMinor, invoice.currency)} is within ${(fit.variance * 100).toFixed(2)}% of the ${against} (${formatMinor(fit.against === 'balance' ? poBalanceMinor(po) : po.amountMinor, po.currency)}).`,
    );
  }

  if (!invoice.currency) {
    unavailable.push('currency');
    components.currency = 0;
  } else {
    components.currency = invoice.currency === po.currency ? 1 : 0;
    if (invoice.currency !== po.currency) {
      reasons.push(`The invoice is in ${invoice.currency} but the PO is in ${po.currency}.`);
    }
  }

  components.open = po.status === 'open' ? 1 : 0;
  if (po.status !== 'open') reasons.push(`This PO is ${po.status}.`);

  if (!invoice.vendorName) {
    unavailable.push('vendorName');
  }

  return { po, score: weightedScore(components, unavailable), reasons, components };
}

/**
 * Pick the PO this invoice belongs to, out of the vendor's open POs.
 *
 * An exact PO reference wins outright: it is the vendor telling us the answer, and
 * second-guessing it on amount would be worse than flagging the amount separately.
 * Without a reference, a candidate must be both strong and clearly ahead of the
 * runner-up; otherwise the result is ambiguous and a human picks.
 *
 * @param {Invoice} invoice
 * @param {PurchaseOrder[]} pos
 * @returns {MatchResult}
 */
export function matchPurchaseOrder(invoice, pos) {
  const scored = pos
    .map((po) => scoreCandidate(invoice, po))
    .sort((a, b) => b.score - a.score);
  const candidates = scored.filter((c) => c.score >= POLICY.matchScoreFloor);

  if (candidates.length === 0) {
    return { matched: null, candidates: [], basis: 'none' };
  }

  const exact = candidates.filter((c) => c.components.poReference === 1);
  if (exact.length === 1) {
    return { matched: exact[0].po, candidates, basis: 'po_reference' };
  }
  if (exact.length > 1) {
    // The same PO number on two POs is a procurement data problem, not ours to resolve.
    return { matched: null, candidates, basis: 'ambiguous' };
  }

  const [best, runnerUp] = candidates;
  const clearlyAhead = !runnerUp || best.score - runnerUp.score >= 0.15;
  if (best.score >= POLICY.matchScoreConfident && clearlyAhead) {
    return { matched: best.po, candidates, basis: 'vendor_and_amount' };
  }
  return { matched: null, candidates, basis: 'ambiguous' };
}
