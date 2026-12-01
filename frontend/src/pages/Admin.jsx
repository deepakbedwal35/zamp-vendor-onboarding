// Admin settings page: toggles the AI off switch via services/admin.js (used by App.jsx).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ErrorNotice, Loading, Notice, PageTitle, Panel } from '../components/ui/ui.jsx';
import { fetchSettings, updateSettings } from '../services/admin.js';

export default function AdminPage() {
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: fetchSettings,
  });
  const save = useMutation({
    /** @param {boolean} aiEnabled */
    mutationFn: (aiEnabled) => updateSettings(aiEnabled),
    onSuccess: (data) => qc.setQueryData(['settings'], data),
  });

  if (settings.isPending) return <Loading />;
  if (settings.isError) return <ErrorNotice error={settings.error} />;
  const on = settings.data.aiEnabled;

  return (
    <div className="max-w-2xl">
      <PageTitle>Settings</PageTitle>
      <Panel title="AI checks">
        <div className="space-y-4">
          <p className="text-sm">
            The AI reads documents, judges unclear name matches and drafts merchant messages. Rules still make every decision.
          </p>
          <p className="text-sm">
            While AI is off, new runs skip those steps and go to manual review. Runs already finished are not changed.
          </p>
          <Notice tone={on ? 'good' : 'warn'} title={on ? 'AI is on' : 'AI is off: new runs go to manual review'} />
          <ErrorNotice error={save.error} />
          <Button variant={on ? 'secondary' : 'primary'} disabled={save.isPending} onClick={() => save.mutate(!on)}>
            {save.isPending ? 'Saving…' : on ? 'Turn AI off' : 'Turn AI on'}
          </Button>
        </div>
      </Panel>
    </div>
  );
}
