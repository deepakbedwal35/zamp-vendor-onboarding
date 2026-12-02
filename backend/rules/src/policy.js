// Every tunable number the decision engine uses, in one place (used by all rule modules).
// Changing a value here changes the decision policy; nothing else hard-codes a threshold.

/**
 * Amounts are compared in minor units (paise, cents) as integers, so no rule ever
 * does floating-point arithmetic on money.
 */
export const POLICY = Object.freeze({
  /** Price/total variance against the PO, as a fraction of the PO amount. */
  tolerance: {
    /** At or under this -> the variance alone does not block approval. */
    autoApprove: 0.02,
    /** Between autoApprove and this -> a human decides. */
    review: 0.05,
    /**
     * Small absolute allowance, so a tiny PO does not fail on rounding.
     * Keyed by currency, in minor units. 500 INR / 10 USD.
     */
    floorMinor: { INR: 50_000, USD: 1_000 },
  },

  /** Rounding slack when checking that numbers on the invoice add up, in minor units. */
  arithmeticSlackMinor: 100,

  /** A line-item total that differs from qty x unitPrice by more than this is a real error. */
  lineSlackMinor: 100,

  /** Two invoices from one vendor for the same amount within this many days look like a resend. */
  nearDuplicateDays: 10,

  /** Minimum AI confidence before an AI-derived field or judgment may support a pass. */
  aiConfidence: {
    /** Below this, an extracted field is treated as not read at all. */
    fieldFloor: 0.5,
    /** Below this, a field is usable but the invoice cannot auto-approve on it. */
    fieldTrusted: 0.8,
    /** Below this, a vendor-name judgment cannot settle the comparison. */
    nameVerdict: 0.8,
  },

  /** How far ahead of today an invoice date may be dated. */
  maxFutureDays: 1,

  /** An invoice older than this is flagged for review, not rejected. */
  staleInvoiceDays: 120,

  /** Candidate POs scoring below this are not offered as matches at all. */
  matchScoreFloor: 0.35,

  /** A single candidate at or above this score is treated as the match. */
  matchScoreConfident: 0.75,
});

/**
 * The absolute tolerance floor for a currency, in minor units.
 * @param {string} currency
 * @returns {number}
 */
export function toleranceFloorMinor(currency) {
  return POLICY.tolerance.floorMinor[/** @type {'INR'} */ (currency)] ?? 0;
}
