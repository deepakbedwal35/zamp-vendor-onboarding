// Current-user React Query hook and the per-role home route (used by the guards and header).
import { useQuery } from '@tanstack/react-query';
import { fetchMe } from '../services/auth.js';

/**
 * @typedef {import('../utils/types.js').Role} Role
 */

/**
 * Who is signed in, plus the demo logins on offer.
 *
 * Never retried and never treated as an error: a visitor with no session is a normal
 * answer, not a failure, so the landing page renders the same way for everyone.
 */
export function useSession() {
  return useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
    retry: false,
    staleTime: 60_000,
  });
}

/**
 * @param {Role} role
 * @returns {string}
 */
export function homeFor(role) {
  if (role === 'vendor') return '/my-invoices';
  if (role === 'admin') return '/admin';
  return '/queue';
}
