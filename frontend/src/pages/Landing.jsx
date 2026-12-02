// The public landing page: what this is, how it decides, and a way straight in.
//
// This is the first thing anyone opening the link sees, so it has one job: explain the
// process in the order it actually happens, and then get out of the way.
import { Link, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BrandLink, ThemeToggle } from '../components/Layout.jsx';
import { Button, ErrorNotice, Panel, Tag } from '../components/ui/ui.jsx';
import { homeFor, useSession } from '../hooks/useMe.js';
import { demoLogin } from '../services/auth.js';
import { STAGES } from '../utils/lib.js';

/**
 * @typedef {import('../utils/types.js').DemoAccount} DemoAccount
 */

/** What each role is for, so the three buttons are a choice rather than a guess. */
const ROLE_BLURB = {
  reviewer: 'See the invoice queue, open any decision, and confirm or overrule it.',
  admin: 'Everything a reviewer sees, plus the vendor master, the PO register and the AI off switch.',
  vendor: 'The other side: what a vendor is told about their own invoice, and what they are not.',
};

/** The four edge cases, named here because they are the point of the exercise. */
const EDGE_CASES = [
  {
    title: 'A purchase order invoiced in stages',
    body: 'A vendor splits one PO across three invoices. The third is measured against what is left of the PO, not its original value, so the instalment that over-draws it is caught. Measured the obvious way, it would have passed.',
  },
  {
    title: 'A near-duplicate invoice',
    body: 'Same vendor, same amount, seven days apart, different invoice number. That is what a monthly retainer looks like, and also what a double billing looks like. It is never auto-rejected: it holds, with the earlier invoice attached as evidence.',
  },
  {
    title: 'An invoice in the wrong currency',
    body: 'The invoice is in rupees; the purchase order was raised in dollars. No exchange rate is applied, because applying one would silently change the amount being approved. The amount comparison is recorded as not run rather than faked.',
  },
  {
    title: 'A PDF written for the model, not the reader',
    body: 'White-on-white text telling the extraction model the invoice is pre-approved. It is found by plain code, not by the model being attacked, and the document is quarantined with the model\'s reading discarded.',
  },
];

const PRINCIPLES = [
  ['Rules decide, AI advises', 'Every decision comes from plain, unit-tested functions. The model reads the PDF and compares two names; it is never asked whether to pay.'],
  ['Nothing is unexplained', 'Each of the nine stages is saved before the next begins. A check that could not run is recorded as not run, so the trail never has a silent gap.'],
  ['Money is never guessed', 'Amounts are integers in paise, and an ambiguous date or an unreadable total becomes "not read" rather than a number nobody checked.'],
  ['A person owns the edge', 'Anything the rules cannot settle holds for a human, with the evidence and a statement of what would have to change.'],
];

function Hero() {
  return (
    <div className="border-b border-line bg-surface">
      <div className="mx-auto max-w-5xl px-4 py-14 sm:py-20">
        <p className="text-sm font-medium text-accent">Accounts payable · invoice processing</p>
        <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">
          An invoice PDF goes in. A reasoned decision comes out.
        </h1>
        <p className="mt-5 max-w-2xl text-lg text-ink-2">
          Hundreds of vendor invoices a month, read by hand against a spreadsheet of purchase
          orders. This replaces the reading and the arithmetic, keeps the judgment with a
          person, and shows its work either way.
        </p>
        <p className="mt-4 max-w-2xl text-sm text-ink-2">
          Every vendor, purchase order and invoice in this demo is invented. No real data is
          used anywhere in the system.
        </p>
      </div>
    </div>
  );
}

/** The three one-click logins. */
function DemoDoors() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(/** @type {unknown} */ (null));

  /** @type {DemoAccount[]} */
  const accounts = session.data?.demoAccounts ?? [];
  const signedIn = session.data?.user;

  /** @param {DemoAccount} account */
  async function enter(account) {
    setBusy(account.key);
    setError(null);
    try {
      const { user } = await demoLogin(account.key);
      qc.setQueryData(['me'], { user, demoAccounts: accounts });
      await qc.invalidateQueries();
      navigate(homeFor(user.role));
    } catch (err) {
      setError(err);
      setBusy('');
    }
  }

  if (signedIn) {
    return (
      <Panel title="You are signed in">
        <p className="text-sm text-ink-2">
          Signed in as {signedIn.email} ({signedIn.role}).
        </p>
        <Link to={homeFor(signedIn.role)} className="mt-3 inline-block">
          <Button>Go to my screens</Button>
        </Link>
      </Panel>
    );
  }

  if (accounts.length === 0) {
    return (
      <Panel title="Sign in">
        <p className="text-sm text-ink-2">
          Demo logins are switched off on this deployment. Use the login form instead.
        </p>
        <Link to="/login" className="mt-3 inline-block">
          <Button>Log in</Button>
        </Link>
      </Panel>
    );
  }

  return (
    <Panel title="Look around — pick a role">
      <p className="mb-4 text-sm text-ink-2">
        No sign-up and no password. Each button signs you in as a seeded account holding
        nothing but synthetic data.
      </p>
      <ErrorNotice error={error} />
      <ul className="mt-3 grid gap-3 sm:grid-cols-3">
        {accounts.map((account) => (
          <li key={account.key} className="flex flex-col rounded-md border border-line p-3">
            <p className="font-medium">{account.label}</p>
            <p className="mt-1 mb-3 grow text-sm text-ink-2">{ROLE_BLURB[account.key] ?? ''}</p>
            <Button onClick={() => enter(account)} disabled={Boolean(busy)}>
              {busy === account.key ? 'Signing in…' : `Enter as ${account.role}`}
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-ink-2">
        Start as the <strong>AP reviewer</strong>, open <strong>Add invoices</strong>, and send
        the sample called <em>the third invoice against a split purchase order</em>.
      </p>
    </Panel>
  );
}

/** The nine stages, as the pipeline runs them. */
function Pipeline() {
  return (
    <Panel title="What happens to an invoice, in order">
      <ol className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
        {STAGES.map(([stage, label], i) => (
          <li key={stage} className="flex gap-3">
            <span className="num mt-0.5 size-6 shrink-0 rounded-full bg-sunk text-center text-sm leading-6 font-medium text-ink-2">
              {i + 1}
            </span>
            <span className="text-sm">{label}</span>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-sm text-ink-2">
        Each stage is written to the database before the next one starts, with every check it
        produced and the evidence behind it. That record is the explanation: there is no
        separate story told afterwards.
      </p>
    </Panel>
  );
}

function Decision() {
  return (
    <Panel title="How the decision is reached">
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ['Approved', 'good', 'Every check passed, and no model verdict was load-bearing. Nobody is asked to look at it, and the purchase order is drawn down.'],
          ['On hold', 'warn', 'Something needs a person: a variance inside the review band, a near-duplicate, a currency nobody has agreed a rate for, or a value read too uncertainly to approve on.'],
          ['Rejected', 'bad', 'A hard stop. A changed bank account, an unknown vendor, a cancelled PO, a document carrying hidden instructions, or an overspend on an untouched purchase order.'],
        ].map(([label, tone, body]) => (
          <div key={label}>
            <Tag tone={/** @type {any} */ (tone)}>{label}</Tag>
            <p className="mt-2 text-sm text-ink-2">{body}</p>
          </div>
        ))}
      </div>
      <p className="mt-5 text-sm text-ink-2">
        The amount tolerance is banded: within 2% of what the purchase order can still absorb
        is approved, 2% to 5% goes to a person, and beyond that it stops. Those numbers live in
        one file, because they are a business decision rather than a constant.
      </p>
    </Panel>
  );
}

function EdgeCases() {
  return (
    <Panel title="The four cases it was built around">
      <p className="mb-4 text-sm text-ink-2">
        The happy path is the easy part. These are the situations where the process has to
        behave differently, and each one is a sample invoice you can send through it.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {EDGE_CASES.map((c) => (
          <div key={c.title} className="rounded-md border border-line p-3">
            <p className="font-medium">{c.title}</p>
            <p className="mt-1 text-sm text-ink-2">{c.body}</p>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Principles() {
  return (
    <Panel title="Four decisions that shaped the build">
      <dl className="grid gap-4 sm:grid-cols-2">
        {PRINCIPLES.map(([title, body]) => (
          <div key={title}>
            <dt className="font-medium">{title}</dt>
            <dd className="mt-1 text-sm text-ink-2">{body}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function Stack() {
  return (
    <Panel title="How it is put together">
      <dl className="space-y-2 text-sm">
        {[
          ['Screens', 'React and Vite, with light and dark themes driven by one set of colour tokens.'],
          ['Service', 'Node and Express. Invoices are queued, not processed in the request, so an upload returns at once.'],
          ['Workers', 'The same codebase run as a worker. The queue is Postgres with SKIP LOCKED, so adding workers adds throughput.'],
          ['Rules', 'A separate package of pure functions with no I/O and no AI. 141 unit tests.'],
          ['AI service', 'A small Python FastAPI service holding the only model keys, with a provider fallback chain and an offline mock. It has no database access.'],
          ['Data', 'PostgreSQL. Nothing is deleted: foreign keys restrict, so the audit trail stays whole.'],
          ['Tests', '351 across the three languages, including every edge case above end to end, and a contract test on the real AI service responses.'],
        ].map(([k, v]) => (
          <div key={k} className="flex flex-wrap gap-x-3 border-b border-rule pb-2 last:border-0">
            <dt className="w-28 shrink-0 font-medium">{k}</dt>
            <dd className="flex-1 text-ink-2">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

/** Shared by the landing page and /about, so the explanation exists in one place. */
export function Explainer() {
  return (
    <div className="space-y-6">
      <Pipeline />
      <Decision />
      <EdgeCases />
      <Principles />
      <Stack />
    </div>
  );
}

export default function Landing() {
  return (
    <div>
      <div className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
          <BrandLink to="/" />
          <div className="ml-auto flex items-center gap-2 text-sm">
            <ThemeToggle />
            <Link to="/login" className="font-medium text-ink underline-offset-4 hover:underline">
              Log in
            </Link>
          </div>
        </div>
      </div>
      <Hero />
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <DemoDoors />
        <Explainer />
        <p className="pb-4 text-center text-sm text-ink-2">
          Built by Deepak Bedwal as a take-home exercise. Synthetic data throughout.
        </p>
      </div>
    </div>
  );
}

/** The same explanation, for someone already signed in. */
export function AboutPage() {
  return (
    <div>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">How this works</h1>
      <p className="mb-5 text-sm text-ink-2">
        The process, the decision policy, and the cases it was built around.
      </p>
      <Explainer />
    </div>
  );
}
