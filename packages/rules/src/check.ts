import type { Check, Severity } from './types';

type Extra = Pick<Check, 'evidence' | 'fraudSignal' | 'aiAssisted'>;

export function pass(id: string, label: string, reason: string, extra: Extra = {}): Check {
  return { id, label, result: 'pass', severity: 'info', reason, ...extra };
}

export function fail(
  id: string,
  label: string,
  severity: Exclude<Severity, 'info'>,
  reason: string,
  merchantAction: string,
  extra: Extra = {},
): Check {
  return { id, label, result: 'fail', severity, reason, merchantAction, ...extra };
}

export function warn(id: string, label: string, reason: string, merchantAction: string, extra: Extra = {}): Check {
  return { id, label, result: 'warn', severity: 'fixable', reason, merchantAction, ...extra };
}
