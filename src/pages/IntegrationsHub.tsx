import { useEffect, useState } from 'react';
import { Mail, Save, Slack } from 'lucide-react';

type IntegrationsConfig = {
  slack: { enabled: boolean; workspaceName: string; defaultChannel: string; botTokenConfigured: boolean };
  gmail: { enabled: boolean; fromEmail: string; oauthConfigured: boolean };
  outlook: { enabled: boolean };
};

const defaults: IntegrationsConfig = {
  slack: { enabled: false, workspaceName: '', defaultChannel: '', botTokenConfigured: false },
  gmail: { enabled: false, fromEmail: '', oauthConfigured: false },
  outlook: { enabled: false },
};

export default function IntegrationsHub() {
  const [config, setConfig] = useState<IntegrationsConfig>(defaults);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/admin/integrations')
      .then((res) => res.json())
      .then((data) => setConfig({ ...defaults, ...data, slack: { ...defaults.slack, ...(data.slack || {}) }, gmail: { ...defaults.gmail, ...(data.gmail || {}) }, outlook: { ...defaults.outlook, ...(data.outlook || {}) } }))
      .catch(() => setStatus('Unable to load integrations.'));
  }, []);

  const save = async () => {
    setSaving(true);
    const res = await fetch('/api/admin/integrations', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setStatus(data?.error || 'Failed to save integrations.');
    setConfig({ ...defaults, ...data, slack: { ...defaults.slack, ...(data.slack || {}) }, gmail: { ...defaults.gmail, ...(data.gmail || {}) }, outlook: { ...defaults.outlook, ...(data.outlook || {}) } });
    setStatus('Integrations saved. Notifications will use account assignments for recipient context.');
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Administration</p>
        <h1 className="text-3xl font-bold text-zinc-900">Integrations Hub</h1>
        <p className="mt-1 max-w-3xl text-sm text-zinc-500">Configure Slack and Gmail once globally. Account events only provide context and recipients; accounts do not store integration settings.</p>
      </div>

      {status && <div className="rounded-xl border border-zinc-200 bg-white p-3 text-sm text-zinc-600">{status}</div>}

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-3"><Slack className="h-5 w-5 text-primary" /><h2 className="text-xl font-bold text-zinc-900">Slack Workspace</h2></div>
          <label className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-700"><input type="checkbox" checked={config.slack.enabled} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, enabled: e.target.checked } })} /> Enable Slack notifications</label>
          <input value={config.slack.workspaceName} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, workspaceName: e.target.value } })} placeholder="Workspace name" className="mb-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
          <input value={config.slack.defaultChannel} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, defaultChannel: e.target.value } })} placeholder="Default channel or DM fallback" className="mb-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
          <label className="flex items-center gap-2 text-sm font-semibold text-zinc-700"><input type="checkbox" checked={config.slack.botTokenConfigured} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, botTokenConfigured: e.target.checked } })} /> Bot token configured securely</label>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-3"><Mail className="h-5 w-5 text-primary" /><h2 className="text-xl font-bold text-zinc-900">Gmail OAuth</h2></div>
          <label className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-700"><input type="checkbox" checked={config.gmail.enabled} onChange={(e) => setConfig({ ...config, gmail: { ...config.gmail, enabled: e.target.checked } })} /> Enable Gmail notifications</label>
          <input value={config.gmail.fromEmail} onChange={(e) => setConfig({ ...config, gmail: { ...config.gmail, fromEmail: e.target.value } })} placeholder="From email" className="mb-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
          <label className="flex items-center gap-2 text-sm font-semibold text-zinc-700"><input type="checkbox" checked={config.gmail.oauthConfigured} onChange={(e) => setConfig({ ...config, gmail: { ...config.gmail, oauthConfigured: e.target.checked } })} /> OAuth credentials configured securely</label>
        </div>
      </section>

      <div className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm text-zinc-600 shadow-sm">
        <h2 className="mb-2 font-bold text-zinc-900">Notification routing</h2>
        <p>Supported account events notify assigned Primary CSM, Secondary CSA, and Secondary CSA 2 users based on their notification preferences. No Slack or Gmail fields are stored on account records.</p>
      </div>

      <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white disabled:opacity-60"><Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save Integrations'}</button>
    </div>
  );
}
