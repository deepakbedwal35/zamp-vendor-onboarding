import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.js';
import { Button, ErrorNotice, Field, inputClass } from '../ui.jsx';

/**
 * @typedef {import('react').FormEvent} FormEvent
 * @typedef {import('../types.js').User} User
 */

/** @param {{ mode: 'login' | 'signup' }} props */
function AuthForm({ mode }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const isLogin = mode === 'login';

  const submit = useMutation({
    mutationFn: () => /** @type {Promise<{ user: User }>} */ (api(`/api/auth/${mode}`, { method: 'POST', json: { email, password } })),
    onSuccess: ({ user }) => {
      qc.clear();
      qc.setQueryData(['me'], user);
      navigate('/', { replace: true });
    },
  });

  /** @param {FormEvent} e */
  function onSubmit(e) {
    e.preventDefault();
    submit.mutate();
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <p className="mb-6 text-sm text-ink-2">OnboardCheck · Payvora</p>
      <h1 className="text-2xl font-semibold tracking-tight">{isLogin ? 'Log in' : 'Create a merchant account'}</h1>
      <p className="mt-1 mb-6 text-sm text-ink-2">
        {isLogin ? 'Merchants, reviewers and admins all log in here.' : 'Sign up to apply for a Payvora merchant account.'}
      </p>
      <form onSubmit={onSubmit} className="space-y-4 rounded-md border border-line bg-surface p-5" noValidate>
        <ErrorNotice error={submit.error} />
        <Field id="email" label="Email">
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </Field>
        <Field id="password" label="Password" hint={isLogin ? undefined : 'At least 8 characters.'}>
          <input
            id="password"
            type="password"
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            required
            minLength={isLogin ? undefined : 8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Button type="submit" disabled={submit.isPending} className="w-full">
          {submit.isPending ? 'Please wait…' : isLogin ? 'Log in' : 'Create account'}
        </Button>
      </form>
      <p className="mt-4 text-sm text-ink-2">
        {isLogin ? 'New merchant? ' : 'Already have an account? '}
        <Link to={isLogin ? '/signup' : '/login'} className="font-medium text-ink underline underline-offset-4">
          {isLogin ? 'Create an account' : 'Log in'}
        </Link>
      </p>
    </main>
  );
}

export const LoginPage = () => <AuthForm mode="login" />;
export const SignupPage = () => <AuthForm mode="signup" />;
