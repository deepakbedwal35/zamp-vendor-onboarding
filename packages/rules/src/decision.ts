import type { Check, Risk, Status } from './types';

export interface ActionItem {
  id: string;
  text: string;
}

export interface Decision {
  status: Status;
  risk: Risk;
  aiAssisted: boolean;
  /** True when a reviewer must confirm before anything final happens (spec §11). */
  needsConfirmation: boolean;
  /** True when any non-pass check is a fraud signal: the merchant then only sees "Under review". */
  hasFraudSignal: boolean;
  actionItems: ActionItem[];
  summary: string;
}

/** Combine all checks into a status, risk and confirmation gate. Pure and deterministic: no AI. */
export function decide(checks: Check[]): Decision {
  const notPassed = checks.filter((c) => c.result !== 'pass');
  const status: Status = checks.some((c) => c.result === 'fail' && c.severity === 'critical')
    ? 'REJECTED'
    : notPassed.length > 0
      ? 'PENDING'
      : 'APPROVED';
  const hasFraudSignal = notPassed.some((c) => c.fraudSignal);
  const risk: Risk = hasFraudSignal ? 'HIGH' : notPassed.length > 0 ? 'MEDIUM' : 'LOW';
  const aiAssisted = checks.some((c) => c.aiAssisted);
  const needsConfirmation = status === 'REJECTED' || (status === 'APPROVED' && aiAssisted);
  const actionItems = notPassed
    .filter((c): c is Check & { merchantAction: string } => Boolean(c.merchantAction))
    .map((c) => ({ id: c.id, text: c.merchantAction }));

  return {
    status,
    risk,
    aiAssisted,
    needsConfirmation,
    hasFraudSignal,
    actionItems,
    summary: summarise(checks, status, risk, needsConfirmation),
  };
}

/** One plain-English paragraph for the reviewer, built from the checks (not written by AI). */
export function summarise(
  checks: Check[],
  status: Status,
  risk: Risk,
  needsConfirmation: boolean,
): string {
  const notPassed = checks.filter((c) => c.result !== 'pass');
  const confirm = needsConfirmation ? ' A reviewer must confirm before this takes effect.' : '';
  if (notPassed.length === 0) {
    const ai = checks.some((c) => c.aiAssisted)
      ? ' Some name comparisons relied on an AI judgment.'
      : '';
    return `All ${checks.length} checks passed. Status ${status}, risk ${risk}.${ai}${confirm}`;
  }
  const labels = notPassed.map((c) => c.label.toLowerCase()).join('; ');
  return `${notPassed.length} of ${checks.length} checks need attention: ${labels}. Status ${status}, risk ${risk}.${confirm}`;
}
