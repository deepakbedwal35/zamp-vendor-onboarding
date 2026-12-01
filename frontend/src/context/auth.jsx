// Route guards for role-based access control and home redirection (used by App.jsx).
import { useQuery } from '@tanstack/react-query';
import { Navigate, Outlet } from 'react-router';
import { Header } from '../components/Layout.jsx';
import { Loading } from '../components/ui/ui.jsx';
import { homeFor, useMe } from '../hooks/useMe.js';
import { fetchApplications } from '../services/applications.js';

/**
 * @typedef {import('../utils/types.js').Role} Role
 */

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
    queryFn: fetchApplications,
    enabled: isMerchant,
  });
  if (me.isPending || (isMerchant && runs.isPending)) return <Loading />;
  if (!me.data) return <Navigate to="/login" replace />;
  if (isMerchant && runs.data?.length === 0) return <Navigate to="/apply" replace />;
  return <Navigate to={homeFor(me.data.role)} replace />;
}
