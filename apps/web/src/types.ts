// Shapes returned by the API, as listed in docs/contracts.md §3.
import type { Check, CheckResult, DocType, MerchantForm, Risk, Status } from '@onboard/rules';

export type { Check, CheckResult, DocType, MerchantForm, Risk, Status };

export type Role = 'merchant' | 'reviewer' | 'admin';
export interface User {
  id: string;
  email: string;
  role: Role;
}

export type MerchantState = 'checking' | 'approved' | 'confirming' | 'action_needed' | 'under_review' | 'rejected';
export type RunStatus = Status | 'running' | 'error';

export interface ActionItem {
  id: string;
  text: string;
}
export interface DocumentRef {
  id: string;
  docType: DocType;
  filename: string;
}

export interface MerchantRunSummary {
  id: string;
  runNumber: number;
  state: MerchantState;
  headline: string;
  startedAt: string;
}

export interface MerchantStep {
  stage: string;
  status: 'running' | CheckResult;
  passed: number;
  problems: { label: string; result: CheckResult; reason: string; action: string | null }[];
  startedAt: string | null;
  finishedAt: string | null;
}

export interface MerchantRun extends MerchantRunSummary {
  steps: MerchantStep[];
  actionItems: ActionItem[];
  message: { subject: string; body: string; sentAt: string } | null;
  canResubmit: boolean;
  form: Partial<MerchantForm>;
  documents: DocumentRef[];
  finishedAt: string | null;
}

export interface SampleSummary {
  key: string;
  title: string;
  expected: unknown;
  hasFollowup: boolean;
}
export interface SampleDoc {
  docType: DocType;
  url: string;
}
export interface Sample {
  key: string;
  title: string;
  form: MerchantForm;
  documents: SampleDoc[];
  followupDocuments: SampleDoc[];
}

export interface QueueRun {
  id: string;
  merchantId: string;
  merchantName: string;
  runNumber: number;
  status: RunStatus;
  risk: Risk | null;
  aiAssisted: boolean;
  awaitingConfirmation: boolean;
  overridden: boolean;
  startedAt: string;
}

export interface Stats {
  runs: number;
  approved: number;
  pending: number;
  rejected: number;
  straightThrough: number;
  awaitingConfirmation: number;
  firstTimeRight: number;
  queue: { queued: number; running: number; failed: number };
}

export type StepStatus = 'running' | CheckResult;
export interface Step {
  stage: string;
  seq: number;
  status: StepStatus;
  checks: Check[];
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ExtractedField {
  value: string | null;
  confidence: number;
}
export interface ReviewDocument extends DocumentRef {
  isScanned: boolean;
  hiddenTextFound: boolean;
  extracted: {
    docTypeDetected: string;
    hiddenText: { found: boolean; reasons: string[]; snippets: string[] };
    fields: Record<string, ExtractedField>;
  } | null;
}

export interface ReviewMessage {
  id: string;
  status: 'draft' | 'sent';
  source: 'ai' | 'template';
  notes: string[];
  subject: string;
  body: string;
  sentAt: string | null;
}

export interface ReviewRun {
  id: string;
  runNumber: number;
  status: RunStatus;
  effectiveStatus: RunStatus;
  risk: Risk | null;
  summary: string | null;
  aiAssisted: boolean;
  needsConfirmation: boolean;
  confirmedAt: string | null;
  override: { status: Status; reason: string } | null;
  hasFraudSignal: boolean;
  actionItems: ActionItem[];
  merchant: {
    id: string;
    legalName: string;
    tradeName: string | null;
    entityType: string;
    state: string;
    activatedAt: string | null;
  };
  form: Partial<MerchantForm>;
  steps: Step[];
  documents: ReviewDocument[];
  message: ReviewMessage | null;
  history: { id: string; runNumber: number; status: RunStatus; startedAt: string }[];
  aiCalls: { task: string; model: string; prompt_version: number; latency_ms: number; ok: boolean; error: string | null }[];
  startedAt: string;
  finishedAt: string | null;
}
