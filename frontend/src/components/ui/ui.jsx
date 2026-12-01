// Small shared UI primitives, Tailwind only. Results always show colour, an icon and words together (used by pages and context/auth.jsx).
import { ApiError } from '../../services/client.js';

/**
 * @typedef {import('react').ButtonHTMLAttributes<HTMLButtonElement>} ButtonHTMLAttributes
 * @typedef {import('react').ReactNode} ReactNode
 * @typedef {import('../../utils/lib.js').BadgeInfo} BadgeInfo
 * @typedef {import('../../utils/lib.js').Tone} Tone
 */

/** @type {Record<Tone, string>} */
const TONE = {
  good: 'bg-good-bg text-good',
  warn: 'bg-warn-bg text-warn',
  bad: 'bg-bad-bg text-bad',
  busy: 'bg-busy-bg text-busy',
  neutral: 'bg-sunk text-ink-2',
};

/** @type {Record<Tone, string>} */
const ICON_PATH = {
  good: 'M3.5 8.5l3 3 6-7',
  warn: 'M8 3v6M8 12v.5',
  bad: 'M4 4l8 8M12 4l-8 8',
  busy: 'M8 4v4l2.5 2',
  neutral: 'M4 8h8',
};

/** @param {{ tone: Tone }} props */
export function ToneIcon({ tone }) {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden="true">
      <path d={ICON_PATH[tone]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** @param {{ info: BadgeInfo, size?: 'sm' | 'md' }} props */
export function Badge({ info, size = 'sm' }) {
  const pad = size === 'md' ? 'px-2 py-1 text-sm' : 'px-1.5 py-0.5 text-xs';
  return (
    <span className={`inline-flex items-center gap-1 rounded-sm font-medium whitespace-nowrap ${pad} ${TONE[info.tone]}`}>
      <ToneIcon tone={info.tone} />
      {info.text}
    </span>
  );
}

/**
 * A plain tag for flags such as "AI-assisted"; never colour alone, the words carry it.
 * @param {{ children: ReactNode, tone?: Tone }} props
 */
export function Tag({ children, tone = 'neutral' }) {
  return <span className={`inline-flex items-center rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[tone]}`}>{children}</span>;
}

/** @param {ButtonHTMLAttributes & { variant?: 'primary' | 'secondary' | 'danger' }} props */
export function Button({ variant = 'primary', className = '', ...props }) {
  const look = {
    primary: 'bg-ink text-white hover:bg-[#2c3135] active:bg-black',
    secondary: 'bg-surface text-ink border border-control hover:bg-sunk active:bg-line',
    danger: 'bg-bad text-white hover:bg-[#7f1717] active:bg-[#661212]',
  }[variant];
  return (
    <button
      type="button"
      className={`inline-flex min-h-10 items-center justify-center rounded-sm px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${look} ${className}`}
      {...props}
    />
  );
}

export const inputClass =
  'block w-full rounded-sm border border-control bg-surface px-3 py-2 text-base text-ink sm:text-sm aria-[invalid=true]:border-bad';

/** @param {{ id: string, label: string, error?: string, hint?: string, children: ReactNode }} props */
export function Field({ id, label, error, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-ink-2">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="mt-1 flex items-center gap-1 text-sm text-bad">
          <ToneIcon tone="bad" />
          {error}
        </p>
      )}
    </div>
  );
}

/** @param {{ title?: ReactNode, action?: ReactNode, children: ReactNode, className?: string }} props */
export function Panel({ title, action, children, className = '' }) {
  return (
    <section className={`rounded-md border border-line bg-surface ${className}`}>
      {title && (
        <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          {action}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

/** @param {{ tone: Tone, title?: string, children?: ReactNode }} props */
export function Notice({ tone, title, children }) {
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={`flex gap-2 rounded-sm px-3 py-2.5 text-sm ${TONE[tone]}`}>
      <span className="mt-0.5">
        <ToneIcon tone={tone} />
      </span>
      <div>
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
    </div>
  );
}

/** @param {{ error: unknown }} props */
export function ErrorNotice({ error }) {
  if (!error) return null;
  const message = error instanceof ApiError ? error.message : 'Could not reach the server. Please try again.';
  return <Notice tone="bad">{message}</Notice>;
}

/** @param {{ what?: string }} props */
export function Loading({ what = 'Loading' }) {
  return (
    <p role="status" className="py-8 text-sm text-ink-2">
      {what}…
    </p>
  );
}

/** @param {{ children: ReactNode, sub?: ReactNode }} props */
export function PageTitle({ children, sub }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-semibold tracking-tight">{children}</h1>
      {sub && <p className="mt-1 text-sm text-ink-2">{sub}</p>}
    </div>
  );
}
