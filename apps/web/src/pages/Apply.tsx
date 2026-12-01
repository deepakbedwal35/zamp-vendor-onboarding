import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api, ApiError, buildApplicationData, fetchFile, fieldErrors } from '../api';
import { DOC_LABEL } from '../lib';
import type { DocType, MerchantForm, MerchantRun, Sample, SampleDoc, SampleSummary } from '../types';
import { Button, ErrorNotice, Field, inputClass, Loading, Notice, PageTitle, Panel } from '../ui';

const EMPTY: MerchantForm = {
  legalName: '',
  tradeName: '',
  entityType: 'sole_proprietor',
  addressLine: '',
  city: '',
  state: '',
  pinCode: '',
  contactName: '',
  contactEmail: '',
  gstin: '',
  pan: '',
  bankAccountHolder: '',
  bankAccountNumber: '',
  ifsc: '',
};

type TextKey = Exclude<keyof MerchantForm, 'entityType'>;
const GROUPS: { title: string; fields: [TextKey, string, string?][] }[] = [
  {
    title: 'Business',
    fields: [
      ['legalName', 'Legal name'],
      ['tradeName', 'Trade name (optional)'],
    ],
  },
  {
    title: 'Address',
    fields: [
      ['addressLine', 'Address'],
      ['city', 'City'],
      ['state', 'State'],
      ['pinCode', 'PIN code', 'numeric'],
    ],
  },
  {
    title: 'Contact',
    fields: [
      ['contactName', 'Contact name'],
      ['contactEmail', 'Contact email', 'email'],
    ],
  },
  {
    title: 'Tax and bank details',
    fields: [
      ['gstin', 'GSTIN'],
      ['pan', 'PAN'],
      ['bankAccountHolder', 'Bank account holder'],
      ['bankAccountNumber', 'Bank account number', 'numeric'],
      ['ifsc', 'IFSC'],
    ],
  },
];

const DOC_TYPES: DocType[] = ['tax_certificate', 'bank_proof'];

export default function ApplyPage() {
  const [params] = useSearchParams();
  const fromRun = params.get('from');
  const previous = useQuery({
    queryKey: ['run', fromRun],
    queryFn: () => api<MerchantRun>(`/api/runs/${fromRun}`),
    enabled: !!fromRun,
  });
  if (fromRun && previous.isPending) return <Loading what="Loading your last application" />;
  if (fromRun && previous.isError) return <ErrorNotice error={previous.error} />;
  const initial = previous.data ? { ...EMPTY, ...previous.data.form } : EMPTY;
  return <ApplyForm key={fromRun ?? 'new'} initial={initial} previous={previous.data} />;
}

function ApplyForm({ initial, previous }: { initial: MerchantForm; previous?: MerchantRun }) {
  const [form, setForm] = useState<MerchantForm>(initial);
  const [files, setFiles] = useState<Partial<Record<DocType, File>>>({});
  const [sampleNote, setSampleNote] = useState<string | null>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const isResubmit = !!previous;

  const samples = useQuery({
    queryKey: ['samples'],
    queryFn: () => api<{ scenarios: SampleSummary[] }>('/api/samples').then((r) => r.scenarios),
  });

  const loadSample = useMutation({
    mutationFn: async ({ key, followup }: { key: string; followup: boolean }) => {
      const sample = await api<Sample>(`/api/samples/${encodeURIComponent(key)}`);
      const docs: SampleDoc[] = followup ? sample.followupDocuments : sample.documents;
      const loaded = await Promise.all(docs.map(async (d) => [d.docType, await fetchFile(d.url, d.docType)] as const));
      return { sample, followup, loaded: Object.fromEntries(loaded) as Partial<Record<DocType, File>> };
    },
    onSuccess: ({ sample, followup, loaded }) => {
      if (!followup) setForm({ ...EMPTY, ...sample.form });
      setFiles((f) => ({ ...f, ...loaded }));
      setSampleNote(followup ? `Attached the follow-up documents from "${sample.title}".` : `Loaded "${sample.title}".`);
    },
  });

  const submit = useMutation({
    mutationFn: () => api<{ runId: string }>('/api/applications', { method: 'POST', body: buildApplicationData(form, files) }),
    onSuccess: ({ runId }) => {
      qc.invalidateQueries({ queryKey: ['applications'] });
      navigate(`/applications/${runId}`);
    },
  });

  const errors = fieldErrors(submit.error);
  const topError = submit.error instanceof ApiError && submit.error.status === 400 && Object.keys(errors).length > 0 ? null : submit.error;
  const set = (key: keyof MerchantForm, value: string) => setForm((f) => ({ ...f, [key]: value }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    submit.mutate();
  }

  const scenarios = samples.data ?? [];
  const followups = scenarios.filter((s) => s.hasFollowup);

  return (
    <div className="max-w-3xl">
      <PageTitle sub={isResubmit ? 'Your last answers are filled in. Change what was flagged and send it again.' : 'Fill in your business details and attach two PDFs.'}>
        {isResubmit ? 'Fix and resubmit' : 'Apply for a merchant account'}
      </PageTitle>

      {(scenarios.length > 0 || loadSample.error || sampleNote) && (
        <div className="mb-6 space-y-3 rounded-md border border-dashed border-control bg-surface p-4">
          <h2 className="text-sm font-semibold">Demo samples</h2>
          {!isResubmit && scenarios.length > 0 && (
            <SamplePicker
              id="sample"
              label="Load a sample application"
              options={scenarios}
              busy={loadSample.isPending}
              button="Load sample"
              onPick={(key) => loadSample.mutate({ key, followup: false })}
            />
          )}
          {isResubmit && followups.length > 0 && (
            <SamplePicker
              id="followup"
              label="Attach a sample's follow-up documents"
              options={followups}
              busy={loadSample.isPending}
              button="Attach follow-up"
              onPick={(key) => loadSample.mutate({ key, followup: true })}
            />
          )}
          <ErrorNotice error={loadSample.error} />
          {sampleNote && <p className="text-sm text-ink-2">{sampleNote}</p>}
        </div>
      )}

      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <ErrorNotice error={topError} />
        {Object.keys(errors).length > 0 && <Notice tone="bad">Some fields need attention. They are marked below.</Notice>}

        {GROUPS.map((group, i) => (
          <Panel key={group.title} title={group.title}>
            <div className="grid gap-4 sm:grid-cols-2">
              {group.fields.map(([key, label, mode]) => (
                <Field key={key} id={key} label={label} error={errors[key]}>
                  <input
                    id={key}
                    type={mode === 'email' ? 'email' : 'text'}
                    inputMode={mode === 'numeric' ? 'numeric' : undefined}
                    value={form[key] ?? ''}
                    onChange={(e) => set(key, e.target.value)}
                    aria-invalid={!!errors[key]}
                    aria-describedby={errors[key] ? `${key}-error` : undefined}
                    className={inputClass}
                  />
                </Field>
              ))}
              {i === 0 && (
                <Field id="entityType" label="Entity type" error={errors.entityType}>
                  <select id="entityType" value={form.entityType} onChange={(e) => set('entityType', e.target.value)} className={inputClass}>
                    <option value="sole_proprietor">Sole proprietor</option>
                    <option value="partnership">Partnership</option>
                    <option value="company">Company</option>
                  </select>
                </Field>
              )}
            </div>
          </Panel>
        ))}

        <Panel title="Documents">
          <p className="mb-4 text-sm text-ink-2">PDF only, up to 5 MB each.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {DOC_TYPES.map((docType) => {
              const prev = previous?.documents.find((d) => d.docType === docType);
              const chosen = files[docType];
              return (
                <Field key={docType} id={docType} label={DOC_LABEL[docType]} error={errors[docType]}>
                  <input
                    id={docType}
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      setFiles((f) => ({ ...f, [docType]: file }));
                    }}
                    className="block w-full text-sm file:mr-3 file:min-h-9 file:rounded-sm file:border file:border-control file:bg-surface file:px-3 file:text-sm file:font-medium hover:file:bg-sunk"
                  />
                  <p className="mt-1 text-xs text-ink-2">
                    {chosen ? `Attached: ${chosen.name}` : prev ? `Keeps ${prev.filename} from your last application unless you choose a new file.` : 'No file attached yet.'}
                  </p>
                </Field>
              );
            })}
          </div>
        </Panel>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={submit.isPending}>
            {submit.isPending ? 'Sending…' : isResubmit ? 'Resubmit application' : 'Submit application'}
          </Button>
          <p className="text-sm text-ink-2">We check it straight away. It usually takes a few seconds.</p>
        </div>
      </form>
    </div>
  );
}

function SamplePicker(props: { id: string; label: string; options: SampleSummary[]; busy: boolean; button: string; onPick: (key: string) => void }) {
  const [key, setKey] = useState(props.options[0]?.key ?? '');
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <div className="flex-1">
        <Field id={props.id} label={props.label}>
          <select id={props.id} value={key} onChange={(e) => setKey(e.target.value)} className={inputClass}>
            {props.options.map((s) => (
              <option key={s.key} value={s.key}>
                {s.key}: {s.title}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Button variant="secondary" disabled={props.busy || !key} onClick={() => props.onPick(key)}>
        {props.busy ? 'Loading…' : props.button}
      </Button>
    </div>
  );
}
