// Shared handling for a failed AI call: turn an expected unavailability into a
// message, and let anything unexpected keep propagating so it is not swallowed.
import { AiUnavailableError } from '../../clients/ai.js';

/**
 * @param {unknown} err
 * @returns {string}
 */
export function aiFailure(err) {
  if (err instanceof AiUnavailableError) return err.message;
  throw err;
}

/**
 * @param {import('@ap/rules').Check[]} checks
 * @returns {import('@ap/rules').Check[]}
 */
export const dedupeById = (checks) => [...new Map(checks.map((c) => [c.id, c])).values()];
