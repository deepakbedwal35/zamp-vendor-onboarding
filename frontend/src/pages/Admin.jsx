// Admin settings: the AI off switch, and what happens when it is off.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ErrorNotice, Loading, Notice, Panel } from '../components/ui/ui.jsx';
import { fetchSettings, updateSettings } from '../services/admin.js';

export default function Admin() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['settings'], queryFn: fetchSettings });
  const update = useMutation({
    /** @param {boolean} aiEnabled */
    mutationFn: (aiEnabled) => updateSettings(aiEnabled),
    onSuccess: (data) => qc.setQueryData(['settings'], data),
  });

  if (settings.isPending) return <Loading />;
  const aiEnabled = settings.data?.aiEnabled ?? true;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-ink-2">One switch, and what it changes.</p>
      </div>

      <Panel title="The AI off switch">
        <ErrorNotice error={update.error} />
        <p className="text-sm text-ink-2">
          Turning the model off does not stop the process. Every deterministic rule still
          runs, so invoices still get a decision — but nothing can be read from a PDF, so
          each one holds for a person. It is the switch to reach for if a model starts
          behaving badly, rather than taking the whole system down.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant={aiEnabled ? 'danger' : 'primary'}
            onClick={() => update.mutate(!aiEnabled)}
            disabled={update.isPending}
          >
            {update.isPending ? 'Saving…' : aiEnabled ? 'Turn the AI off' : 'Turn the AI back on'}
          </Button>
          <span className="text-sm text-ink-2">
            Currently <strong>{aiEnabled ? 'on' : 'off'}</strong>.
          </span>
        </div>
        {!aiEnabled && (
          <div className="mt-4">
            <Notice tone="warn" title="The AI is off">
              New invoices will reach a decision on the rules alone, and every one of them
              will hold for a reviewer.
            </Notice>
          </div>
        )}
      </Panel>

      <Panel title="What the model is and is not allowed to do">
        <ul className="space-y-2 text-sm text-ink-2">
          <li>
            <strong className="text-ink">It reads.</strong> Values come back as strings with a
            confidence and a quote of the line they came from. The quote is checked against the
            real page text before it is shown to anyone.
          </li>
          <li>
            <strong className="text-ink">It compares two names.</strong> Only when
            normalisation could not settle it, and only as a verdict the rules then interpret.
          </li>
          <li>
            <strong className="text-ink">It drafts wording.</strong> Checked in code
            afterwards, and thrown away if it leaves out an action item or promises a payment.
          </li>
          <li>
            <strong className="text-ink">It never decides.</strong> There is no field in its
            response schema for a status or a recommendation, and it is never told what the
            purchase order says, so it has nothing to approve against.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
