// Pipeline stage 3: checks GSTIN, PAN, IFSC, bank account, and PIN formats (used by runPipeline.js).
import { runFormatChecks } from '@onboard/rules';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 */

/**
 * @param {MerchantForm} form
 * @returns {Check[]}
 */
export function runFormatStage(form) {
  return runFormatChecks(form);
}
