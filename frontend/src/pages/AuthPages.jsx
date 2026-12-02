// Login and sign-up, with the one-click demo logins alongside.
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BrandLink, ThemeToggle } from '../components/Layout.jsx';
import { Button, ErrorNotice, Field, Panel, inputClass } from '../components/ui/ui.jsx';
import { homeFor, useSession } from '../hooks/useMe.js';
import { authenticate, demoLogin } from '../services/auth.js';
import { fieldErrors } from '../services/client.js';

/**
 * @param {{ mode: 'login' | 'signup' }} props
 */
function AuthForm({ mode }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const [error, setError] = useState(/** @type {unknown} */ (null));
  const [busy, setBusy] = useState('');

  const demoAccounts = session.data?.demoAccounts ?? [];
  const fields = fieldErrors(error);

  /** @param {import('react').FormEvent<HTMLFormElement>} event */
  async function onSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy('form');
    setError(null);
    try {
      const { user } = await authenticate(
        mode,
        String(form.get('email') ?? ''),
        String(form.get('password') ?? ''),
      );
      qc.setQueryData(['me'], { user, demoAccounts });
      await qc.invalidateQueries();
      navigate(homeFor(user.role));
    } catch (err) {
      setError(err);
      setBusy('');
    }
  }

  /** @param {string} role */
  async function onDemo(role) {
    setBusy(role);
    setError(null);
    try {
      const { user } = await demoLogin(role);
      qc.setQueryData(['me'], { user, demoAccounts });
      await qc.invalidateQueries();
      navigate(homeFor(user.role));
    } catch (err) {
      setError(err);
      setBusy('');
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-5 px-4 py-10">
      <Panel title={mode === 'login' ? 'Log in' : 'Create a vendor account'}>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <ErrorNotice error={error} />
          <Field id="email" label="Email" error={fields.email}>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              className={inputClass}
              aria-invalid={Boolean(fields.email)}
            />
          </Field>
          <Field
            id="password"
            label="Password"
            error={fields.password}
            hint={mode === 'signup' ? 'At least 8 characters.' : undefined}
          >
            <input
              id="password"
              name="password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              className={inputClass}
              aria-invalid={Boolean(fields.password)}
            />
          </Field>
          <Button type="submit" disabled={busy === 'form'} className="w-full">
            {busy === 'form' ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
          </Button>
        </form>
        <p className="mt-4 text-sm text-ink-2">
          {mode === 'login' ? (
            <>
              No account?{' '}
              <Link to="/signup" className="font-medium text-ink underline-offset-4 hover:underline">
                Create a vendor account
              </Link>
            </>
          ) : (
            <>
              Already have one?{' '}
              <Link to="/login" className="font-medium text-ink underline-offset-4 hover:underline">
                Log in
              </Link>
            </>
          )}
        </p>
      </Panel>

      {demoAccounts.length > 0 && (
        <Panel title="Or go straight in">
          <p className="mb-3 text-sm text-ink-2">
            Seeded demo accounts, no password needed. Synthetic data only.
          </p>
          <div className="grid gap-2">
            {demoAccounts.map((account) => (
              <Button
                key={account.key}
                variant="secondary"
                onClick={() => onDemo(account.key)}
                disabled={Boolean(busy)}
              >
                {busy === account.key ? 'Signing in…' : `Enter as ${account.label}`}
              </Button>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

/** @param {{ mode: 'login' | 'signup' }} props */
function AuthShell({ mode }) {
  return (
    <div>
      <div className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
          <BrandLink to="/" />
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>
      </div>
      <AuthForm mode={mode} />
    </div>
  );
}

export function LoginPage() {
  return <AuthShell mode="login" />;
}

export function SignupPage() {
  return <AuthShell mode="signup" />;
}
