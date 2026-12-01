// Pure helpers for the screens; tested in lib.test.ts.
import type { CheckResult, MerchantRun, MerchantState, ReviewRun, RunStatus, StepStatus } from './types';

export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'busy';
export interface BadgeInfo {
  text: string;
  tone: Tone;
}

const STATE_BADGE: Record<MerchantState, BadgeInfo> = {
  checking: { text: 'Checking', tone: 'busy' },
  approved: { text: 'Approved', tone: 'good' },
  confirming: { text: 'Almost there', tone: 'neutral' },
  action_needed: { text: 'Action needed', tone: 'warn' },
  under_review: { text: 'Under review', tone: 'neutral' },
  rejected: { text: 'Not approved', tone: 'bad' },
};
export const stateBadge = (state: MerchantState): BadgeInfo => STATE_BADGE[state];

const STATUS_BADGE: Record<RunStatus, BadgeInfo> = {
  running: { text: 'Running', tone: 'busy' },
  APPROVED: { text: 'Approved', tone: 'good' },
  PENDING: { text: 'Pending', tone: 'warn' },
  REJECTED: { text: 'Rejected', tone: 'bad' },
  error: { text: 'Error: needs a person', tone: 'bad' },
};
export const statusBadge = (status: RunStatus): BadgeInfo => STATUS_BADGE[status];

const RESULT_BADGE: Record<StepStatus, BadgeInfo> = {
  pass: { text: 'Passed', tone: 'good' },
  warn: { text: 'Warning', tone: 'warn' },
  fail: { text: 'Failed', tone: 'bad' },
  running: { text: 'Running', tone: 'busy' },
};
export const resultBadge = (result: CheckResult | StepStatus): BadgeInfo => RESULT_BADGE[result];

/** Merchant polling: 1 s while checking, 5 s while a person is looking, otherwise stop. */
export function merchantPollMs(state: MerchantState | undefined): number | false {
  if (state === 'checking') return 1000;
  if (state === 'confirming' || state === 'under_review') return 5000;
  return false;
}

export const canResubmit = (run: Pick<MerchantRun, 'canResubmit' | 'state'>): boolean =>
  run.canResubmit && run.state !== 'checking';

export const canConfirm = (run: Pick<ReviewRun, 'needsConfirmation' | 'confirmedAt' | 'override'>): boolean =>
  run.needsConfirmation && !run.confirmedAt && !run.override;

export const canOverride = (run: Pick<ReviewRun, 'status'>): boolean => run.status !== 'running';

export const STAGES = [
  ['intake', 'Intake'],
  ['completeness', 'Completeness'],
  ['format', 'Format checks'],
  ['document_reading', 'Document reading'],
  ['cross_checks', 'Cross-checks'],
  ['name_judgment', 'Name judgment'],
  ['decision', 'Decision'],
  ['merchant_message', 'Merchant message'],
] as const;

export const DOC_LABEL = { tax_certificate: 'GST certificate', bank_proof: 'Bank proof' } as const;

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Seconds between two times, e.g. "0.6 s"; a step still running counts up to `now`. */
export function duration(start: string | null, end: string | null, now: number): string {
  if (!start) return '';
  const ms = (end ? Date.parse(end) : now) - Date.parse(start);
  return `${Math.max(0, ms / 1000).toFixed(1)} s`;
}

/** "3 passed, 1 failed" for a stage's checks. */
export function checkCounts(results: string[]): string {
  const n = (r: string) => results.filter((x) => x === r).length;
  return [
    [n('pass'), 'passed'],
    [n('warn'), n('warn') === 1 ? 'warning' : 'warnings'],
    [n('fail'), 'failed'],
  ]
    .filter(([count]) => count)
    .map(([count, word]) => `${count} ${word}`)
    .join(', ');
}

/** The stage a running run is on: the step marked running, else the next one to start. */
export function currentStage(steps: { stage: string; status: string }[]): { index: number; label: string } {
  const running = steps.findIndex((s) => s.status === 'running');
  const stage = running >= 0 ? steps[running]!.stage : STAGES[Math.min(steps.length, STAGES.length - 1)]![0];
  const index = STAGES.findIndex(([s]) => s === stage);
  return { index: index + 1, label: STAGES[index]?.[1] ?? stage };
}

export const percent =(ratio: number): string => `${Math.round(ratio * 100)}%`;
