// Authenticated app header and role-based navigation bar (used by context/auth.jsx).
import { useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, useNavigate } from 'react-router';
import { homeFor } from '../hooks/useMe.js';
import { logout } from '../services/auth.js';

/**
 * @typedef {import('../utils/types.js').Role} Role
 * @typedef {import('../utils/types.js').User} User
 */

function Mark() {
  return (
    <svg viewBox="0 0 24 24" className="size-6 text-accent" aria-hidden="true">
      <path d="M5 3h10l4 4v14H5z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M8.5 13l2.5 2.5 4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** @type {Record<Role, Array<[string, string]>>} */
const NAV = {
  merchant: [
    ['/applications', 'My applications'],
    ['/apply', 'Apply'],
  ],
  reviewer: [['/review', 'Review queue']],
  admin: [
    ['/review', 'Review queue'],
    ['/admin', 'Settings'],
  ],
};

/** @param {{ user: User }} props */
export function Header({ user }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  async function onLogout() {
    await logout().catch(() => undefined);
    qc.clear();
    navigate('/login');
  }
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link to={homeFor(user.role)} className="flex items-center gap-2 font-semibold">
          <Mark />
          <span>
            OnboardCheck <span className="font-normal text-ink-2">· Payvora</span>
          </span>
        </Link>
        <nav aria-label="Main" className="order-3 flex w-full gap-4 text-sm sm:order-none sm:w-auto">
          {NAV[user.role].map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/review'} className={({ isActive }) => (isActive ? 'font-semibold text-ink' : 'text-ink-2 hover:text-ink')}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span className="hidden text-ink-2 sm:inline">{user.email}</span>
          <button type="button" onClick={onLogout} className="font-medium text-ink underline-offset-4 hover:underline">
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}
