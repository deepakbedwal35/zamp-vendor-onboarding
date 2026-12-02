// Route guards: who may see which screens, and where each role starts.
import { Navigate, Outlet } from 'react-router';
import { Header } from '../components/Layout.jsx';
import { Loading } from '../components/ui/ui.jsx';
import { homeFor, useSession } from '../hooks/useMe.js';

/**
 * @typedef {import('../utils/types.js').Role} Role
 */

/**
 * Only lets the listed roles through; anyone else goes to their own home, and a
 * visitor to the login form.
 *
 * This is convenience, not security: every protected route is also checked on the
 * server, so hiding a screen here is never the only thing standing in the way.
 *
 * @param {{ roles: Role[] }} props
 */
export function RequireRole({ roles }) {
  const session = useSession();
  if (session.isPending) return <Loading />;
  const user = session.data?.user;
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return (
    <>
      <Header user={user} />
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <Outlet />
      </main>
    </>
  );
}
