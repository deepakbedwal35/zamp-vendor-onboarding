// Sending invoices in: drop your own PDFs, or send one of the sample invoices.
//
// Samples go through exactly the same upload endpoint as a real file, so what the demo
// shows is the real pipeline rather than a staged version of it.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, ErrorNotice, Loading, Notice, Panel, Tag } from '../components/ui/ui.jsx';
import { submitInvoices } from '../services/invoices.js';
import { fetchScenarioFile, fetchScenarios } from '../services/samples.js';
import { statusBadge } from '../utils/lib.js';

/**
 * @typedef {import('../utils/types.js').Scenario} Scenario
 */

function DropZone({ onFiles, disabled }) {
  const inputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const [over, setOver] = useState(false);

  /** @param {FileList | null} list */
  function take(list) {
    const files = [...(list ?? [])].filter((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (files.length) onFiles(files);
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files);
      }}
      className={`rounded-md border-2 border-dashed p-8 text-center ${over ? 'border-accent bg-sunk' : 'border-control'}`}
    >
      <p className="font-medium">Drop invoice PDFs here</p>
      <p className="mt-1 text-sm text-ink-2">Several at once is fine — each becomes its own decision.</p>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf"
        multiple
        className="sr-only"
        onChange={(e) => {
          take(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />
      <Button variant="secondary" className="mt-4" disabled={disabled} onClick={() => inputRef.current?.click()}>
        Choose files
      </Button>
    </div>
  );
}

/** @param {{ scenario: Scenario, onSend: (s: Scenario) => void, busy: boolean }} props */
function ScenarioCard({ scenario, onSend, busy }) {
  const badge = statusBadge(scenario.expected);
  return (
    <li className="flex flex-col rounded-md border border-line p-3">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <p className="font-medium">{scenario.title}</p>
        {scenario.edgeCase && <Tag tone="warn">edge case</Tag>}
      </div>
      <p className="text-sm text-ink-2">{scenario.what}</p>
      <p className="mt-2 grow text-sm text-ink-2">{scenario.why}</p>
      <div className="mt-3 flex items-center gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => onSend(scenario)}>
          Send this one
        </Button>
        <span className="text-sm text-ink-2">
          should be <Tag tone={badge.tone}>{badge.text}</Tag>
        </span>
        <a
          href={scenario.url}
          target="_blank"
          rel="noreferrer"
          className="ml-auto text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline"
        >
          View PDF
        </a>
      </div>
    </li>
  );
}

export default function Send() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [sent, setSent] = useState(/** @type {Array<{ invoiceId: string, runId: string, filename: string }>} */ ([]));

  const scenarios = useQuery({ queryKey: ['scenarios'], queryFn: fetchScenarios, staleTime: Infinity });

  const send = useMutation({
    /** @param {File[]} files */
    mutationFn: (files) => submitInvoices(files),
    onSuccess: (res) => {
      setSent(res.invoices);
      qc.invalidateQueries({ queryKey: ['queue'] });
      qc.invalidateQueries({ queryKey: ['my-invoices'] });
      // One invoice goes straight to its own decision; a batch stays here so the
      // whole set can be watched as the workers drain the queue.
      if (res.invoices.length === 1) navigate(`/runs/${res.invoices[0].runId}`);
    },
  });

  /** @param {Scenario} scenario */
  async function sendScenario(scenario) {
    const file = await fetchScenarioFile(scenario);
    send.mutate([file]);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Add invoices</h1>
        <p className="mt-1 text-sm text-ink-2">
          In a real deployment these arrive by email. Here you send them yourself — the
          pipeline behind it is the same either way.
        </p>
      </div>

      <ErrorNotice error={send.error} />

      <Panel>
        <DropZone onFiles={(files) => send.mutate(files)} disabled={send.isPending} />
        {send.isPending && <p className="mt-3 text-sm text-ink-2">Uploading and queueing…</p>}
      </Panel>

      {sent.length > 1 && (
        <Panel title={`Queued ${sent.length} invoices`}>
          <Notice tone="busy">
            Each one is now a separate job. Workers pick them up in parallel; the queue page
            shows them as they finish.
          </Notice>
          <ul className="mt-3 space-y-1 text-sm">
            {sent.map((s) => (
              <li key={s.runId}>
                <Link to={`/runs/${s.runId}`} className="text-ink underline-offset-4 hover:underline">
                  {s.filename}
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/queue" className="mt-4 inline-block">
            <Button>Go to the queue</Button>
          </Link>
        </Panel>
      )}

      {scenarios.isPending && <Loading what="Loading the sample invoices" />}

      {scenarios.data && scenarios.data.length > 0 && (
        <Panel title="Sample invoices">
          <p className="mb-4 text-sm text-ink-2">
            Twelve synthetic invoices, each built to exercise one thing. The ones marked as
            edge cases are the interesting ones. Send the split-PO pair in the order listed,
            and the retainer invoice before its near-duplicate, since both depend on history.
          </p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {scenarios.data.map((scenario) => (
              <ScenarioCard
                key={scenario.key}
                scenario={scenario}
                onSend={sendScenario}
                busy={send.isPending}
              />
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
