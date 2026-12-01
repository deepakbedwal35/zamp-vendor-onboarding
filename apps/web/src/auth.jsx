import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, NavLink, Outlet, useNavigate } from 'react-router';
import { api } from './api.js';
import { Loading } from './ui.jsx';

/**
 * @typedef {import('./types.js').MerchantRunSummary} MerchantRunSummary
 * @typedef {import('./types.js').Role} Role
 * @typedef {import('./types.js').User} User
 */

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => /** @type {Promise<{ user: User }>} */ (api('/api/auth/me')).then((r) => r.user),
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
function Header({ user }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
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
          <button type="button" onClick={logout} className="font-medium text-ink underline-offset-4 hover:underline">
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}

/**
 * Only lets in the listed roles; a logged-out user goes to /login.
 * @param {{ roles: Role[] }} props
 */
export function RequireRole({ roles }) {
  const me = useMe();
  if (me.isPending) return <Loading />;
  if (me.isError || !me.data) return <Navigate to="/login" replace />;
  if (!roles.includes(me.data.role)) return <Navigate to={homeFor(me.data.role)} replace />;
  return (
    <>
      <Header user={me.data} />
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <Outlet />
      </main>
    </>
  );
}

/** "/" sends each role to its home; a merchant with no runs starts at /apply. */
export function RoleHome() {
  const me = useMe();
  const isMerchant = me.data?.role === 'merchant';
  const runs = useQuery({
    queryKey: ['applications'],
    // Same key and shape as ApplicationsPage, which reads this cache.
    queryFn: () => /** @type {Promise<{ runs: MerchantRunSummary[] }>} */ (api('/api/applications')).then((r) => r.runs),
    enabled: isMerchant,
  });
  if (me.isPending || (isMerchant && runs.isPending)) return <Loading />;
  if (!me.data) return <Navigate to="/login" replace />;
  if (isMerchant && runs.data?.length === 0) return <Navigate to="/apply" replace />;
  return <Navigate to={homeFor(me.data.role)} replace />;
}
