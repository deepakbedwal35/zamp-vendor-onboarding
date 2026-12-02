// The app header: the mark, role navigation, the theme toggle, and who is signed in.
import { useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, useNavigate } from 'react-router';
import { useTheme } from '../hooks/useTheme.js';
import { homeFor } from '../hooks/useMe.js';
import { logout } from '../services/auth.js';

/**
 * @typedef {import('../utils/types.js').Role} Role
 * @typedef {import('../utils/types.js').User} User
 */

export function Mark() {
  return (
    <svg viewBox="0 0 24 24" className="size-6 text-accent" aria-hidden="true">
      <path d="M5 3h10l4 4v14H5z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M8.5 13l2.5 2.5 4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** @type {Record<Role, Array<[string, string]>>} */
const NAV = {
  vendor: [
    ['/my-invoices', 'My invoices'],
    ['/send', 'Send an invoice'],
  ],
  reviewer: [
    ['/queue', 'Invoice queue'],
    ['/send', 'Add invoices'],
    ['/registers', 'Vendors and POs'],
  ],
  admin: [
    ['/queue', 'Invoice queue'],
    ['/send', 'Add invoices'],
    ['/registers', 'Vendors and POs'],
    ['/admin', 'Settings'],
  ],
};

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      onClick={toggle}
      // The label says what pressing it will do, which is what a screen reader user
      // needs; the icon shows the same thing.
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className="inline-flex size-9 items-center justify-center rounded-sm text-ink-2 hover:bg-sunk hover:text-ink"
    >
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
        {theme === 'dark' ? (
          <path
            d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10l1.4 1.4m0-12.8l-1.4 1.4m-10 10l-1.4 1.4M16 12a4 4 0 11-8 0 4 4 0 018 0z"
            fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
          />
        ) : (
          <path
            d="M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z"
            fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
          />
        )}
      </svg>
    </button>
  );
}

/** @param {{ to: string }} props */
export function BrandLink({ to }) {
  return (
    <Link to={to} className="flex items-center gap-2 font-semibold">
      <Mark />
      <span>
        InvoiceCheck <span className="hidden font-normal text-ink-2 sm:inline">· accounts payable</span>
      </span>
    </Link>
  );
}

/** @param {{ user: User }} props */
export function Header({ user }) {
  const qc = useQueryClient();
  const navigate = useNavigate();

  async function onLogout() {
    await logout().catch(() => undefined);
    qc.clear();
    navigate('/');
  }

  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <BrandLink to={homeFor(user.role)} />
        <nav aria-label="Main" className="order-3 flex w-full gap-4 text-sm sm:order-none sm:w-auto">
          {NAV[user.role].map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => (isActive ? 'font-semibold text-ink' : 'text-ink-2 hover:text-ink')}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <Link to="/about" className="hidden text-ink-2 hover:text-ink sm:inline">
            How it works
          </Link>
          <ThemeToggle />
          <span className="hidden text-ink-2 md:inline">
            {user.email} <span className="rounded-sm bg-sunk px-1.5 py-0.5 text-xs">{user.role}</span>
          </span>
          <button type="button" onClick={onLogout} className="font-medium text-ink underline-offset-4 hover:underline">
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}
