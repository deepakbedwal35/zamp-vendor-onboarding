// Current-user React Query hook and role home route helper (used by context/auth.jsx and components/Layout.jsx).
import { useQuery } from '@tanstack/react-query';
import { fetchMe } from '../services/auth.js';

/**
 * @typedef {import('../utils/types.js').Role} Role
 */

export function useMe() {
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
  return role === 'merchant' ? '/applications' : '/review';
}
