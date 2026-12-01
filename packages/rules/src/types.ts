export type CheckResult = 'pass' | 'warn' | 'fail';
export type Severity = 'info' | 'fixable' | 'critical';
export type EntityType = 'sole_proprietor' | 'partnership' | 'company';
export type Status = 'APPROVED' | 'PENDING' | 'REJECTED';
export type Risk = 'LOW' | 'MEDIUM' | 'HIGH';

export const DOC_TYPES = ['tax_certificate', 'bank_proof'] as const;
export type DocType = (typeof DOC_TYPES)[number];

/** One verifiable rule outcome. Every stage of the pipeline produces these. */
export interface Check {
  id: string; // e.g. 'x.gstin_pan'
  label: string; // short title shown in the reviewer timeline
  result: CheckResult;
  severity: Severity;
  fraudSignal?: boolean; // raises risk to HIGH; never shown to the merchant
  aiAssisted?: boolean; // the result relied on an AI judgment
  reason: string; // plain English, for the reviewer
  evidence?: Record<string, unknown>; // values compared (masked where sensitive)
  merchantAction?: string; // what the merchant must do; safe to show them
}

/** The merchant's application form (India). */
export interface MerchantForm {
  legalName: string;
  tradeName?: string;
  entityType: EntityType;
  addressLine: string;
  city: string;
  state: string;
  pinCode: string;
  contactName: string;
  contactEmail: string;
  gstin: string;
  pan: string;
  bankAccountHolder: string;
  bankAccountNumber: string;
  ifsc: string;
}
