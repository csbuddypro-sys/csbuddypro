import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Mail, MessageSquare, Save, Send, Slack } from 'lucide-react';

type IntegrationsConfig = {
  slack: { enabled: boolean; workspaceName: string; defaultChannel: string; webhookUrl?: string; webhookUrlConfigured: boolean; botTokenConfigured: boolean };
  gmail: { enabled: boolean; fromEmail: string; accessToken?: string; refreshToken?: string; oauthConfigured: boolean };
  outlook: { enabled: boolean; fromEmail: string; accessToken?: string; refreshToken?: string; oauthConfigured: boolean; calendarEnabled: boolean };
  notifications: { qbrDue: boolean; renewalDue: boolean; ticketCreated: boolean; ticketEscalation: boolean; healthScoreDrop: boolean; customerFeedback: boolean };
  routing: { primaryCsm: boolean; secondaryCsa: boolean; manager: boolean };
};

type LogRow = { id: string; channel: string; eventType: string; status?: string; target?: string; message?: string; createdAt?: string };

const defaults: IntegrationsConfig = {
  slack: { enabled: false, workspaceName: '', defaultChannel: '', webhookUrl: '', webhookUrlConfigured: false, botTokenConfigured: false },
  gmail: { enabled: false, fromEmail: '', accessToken: '', refreshToken: '', oauthConfigured: false },
  outlook: { enabled: false, fromEmail: '', accessToken: '', refreshToken: '', oauthConfigured: false, calendarEnabled: false },
  notifications: { qbrDue: true, renewalDue: true, ticketCreated: true, ticketEscalation: true, healthScoreDrop: true, customerFeedback: true },
  routing: { primaryCsm: true, secondaryCsa: true, manager: false },
};

const mergeConfig = (data: any): IntegrationsConfig => ({
  ...defaults,
  ...data,
  slack: { ...defaults.slack, ...(data?.slack || {}), webhookUrl: '' },
  gmail: { ...defaults.gmail, ...(data?.gmail || {}), accessToken: '', refreshToken: '' },
  outlook: { ...defaults.outlook, ...(data?.outlook || {}), accessToken: '', refreshToken: '' },
  notifications: { ...defaults.notifications, ...(data?.notifications || {}) },
  routing: { ...defaults.routing, ...(data?.routing || {}) },
});

export default function IntegrationsHub() {
  const [activeTab, setActiveTab] = useState<'integrations' | 'notifications' | 'logs'>('integrations');
  const [config, setConfig] = useState<IntegrationsConfig>(defaults);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [testEmail, setTestEmail] = useState('');

  const loadLogs = () => {
    fetch('/api/admin/integrations/logs')
      .then((res) => res.json())
      .then((data) => setLogs(Array.isArray(data) ? data : []))
      .catch(() => setLogs([]));
  };

  useEffect(() => {
    fetch('/api/admin/integrations')
      .then((res) => res.json())
      .then((data) => setConfig(mergeConfig(data)))
      .catch(() => setStatus('Unable to load integrations.'));
    loadLogs();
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
    setConfig(mergeConfig(data));
    setStatus('Integrations saved securely. Secrets are stored encrypted and never shown back in the UI.');
  };

  const sendTest = async (channel: 'slack' | 'gmail' | 'outlook') => {
    const res = await fetch('/api/admin/integrations/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel, to: testEmail }),
    });
    const data = await res.json().catch(() => ({}));
    setStatus(data?.message || data?.error || 'Test request completed.');
    loadLogs();
  };

  const integrationCards = [
    { key: 'slack' as const, title: 'Slack', icon: Slack, description: 'Connect a workspace with webhook/OAuth credentials, select a default channel, and send QBR or health alerts.' },
    { key: 'gmail' as const, title: 'Gmail / Google', icon: Mail, description: 'Use Google OAuth tokens to send customer success notification emails from a managed inbox.' },
    { key: 'outlook' as const, title: 'Outlook / Microsoft 365', icon: MessageSquare, description: 'Use Microsoft OAuth tokens for email notifications; calendar integration is ready for future expansion.' },
  ];

  return (
    <div className="space-y-6 pb-12">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Administration</p>
        <h1 className="text-3xl font-bold text-zinc-900">Integrations & Notifications</h1>
        <p className="mt-1 max-w-3xl text-sm text-zinc-500">Configure Slack, Gmail, and Outlook once globally. Account events provide account context and route notifications to assigned users without storing integration credentials on accounts.</p>
      </div>

      {status && <div className="rounded-xl border border-zinc-200 bg-white p-3 text-sm text-zinc-600">{status}</div>}

      <div className="flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm">
        {[
          ['integrations', 'Integrations'],
          ['notifications', 'Notifications'],
          ['logs', 'Logs'],
        ].map(([key, label]) => (
          <button key={key} onClick={() => setActiveTab(key as any)} className={`rounded-xl px-4 py-2 text-sm font-semibold ${activeTab === key ? 'bg-primary text-white' : 'text-zinc-600 hover:bg-zinc-50'}`}>{label}</button>
        ))}
      </div>

      {activeTab === 'integrations' && (
        <section className="grid gap-4 lg:grid-cols-3">
          {integrationCards.map(({ key, title, icon: Icon, description }) => (
            <div key={key} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center gap-3"><Icon className="h-5 w-5 text-primary" /><h2 className="text-xl font-bold text-zinc-900">{title}</h2></div>
              <p className="mb-4 text-sm text-zinc-500">{description}</p>
              <label className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-700"><input type="checkbox" checked={config[key].enabled} onChange={(e) => setConfig({ ...config, [key]: { ...config[key], enabled: e.target.checked } })} /> Enable {title}</label>
              {key === 'slack' ? (
                <>
                  <input value={config.slack.workspaceName} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, workspaceName: e.target.value } })} placeholder="Workspace name" className="mb-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                  <input value={config.slack.defaultChannel} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, defaultChannel: e.target.value } })} placeholder="#customer-success or DM fallback" className="mb-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                  <input type="password" value={config.slack.webhookUrl || ''} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, webhookUrl: e.target.value } })} placeholder={config.slack.webhookUrlConfigured ? 'Webhook configured — paste to replace' : 'Slack webhook URL'} className="mb-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                </>
              ) : (
                <>
                  <input value={config[key].fromEmail} onChange={(e) => setConfig({ ...config, [key]: { ...config[key], fromEmail: e.target.value } })} placeholder="From email" className="mb-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                  <input type="password" value={config[key].accessToken || ''} onChange={(e) => setConfig({ ...config, [key]: { ...config[key], accessToken: e.target.value } })} placeholder={config[key].oauthConfigured ? 'OAuth token configured — paste to replace' : 'OAuth access token'} className="mb-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                  <input type="password" value={config[key].refreshToken || ''} onChange={(e) => setConfig({ ...config, [key]: { ...config[key], refreshToken: e.target.value } })} placeholder="OAuth refresh token (optional)" className="mb-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                </>
              )}
              <div className="mb-4 flex items-center gap-2 rounded-xl bg-zinc-50 p-3 text-xs text-zinc-600"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> {key === 'slack' ? (config.slack.webhookUrlConfigured ? 'Webhook configured' : 'No webhook configured') : (config[key].oauthConfigured ? 'OAuth configured' : 'OAuth not configured')}</div>
              <button onClick={() => sendTest(key)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-700 hover:bg-zinc-50"><Send className="h-4 w-4" /> Send test</button>
            </div>
          ))}
        </section>
      )}

      {activeTab === 'notifications' && (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-3"><Bell className="h-5 w-5 text-primary" /><h2 className="text-xl font-bold text-zinc-900">Event triggers</h2></div>
            {Object.entries({ qbrDue: 'QBR Due', renewalDue: 'Renewal Due', ticketCreated: 'Ticket Created', ticketEscalation: 'Ticket Escalation', healthScoreDrop: 'Health Score Drop', customerFeedback: 'Customer Feedback' }).map(([key, label]) => (
              <label key={key} className="mb-3 flex items-center justify-between rounded-xl border border-zinc-100 px-3 py-2 text-sm"><span>{label}</span><input type="checkbox" checked={(config.notifications as any)[key]} onChange={(e) => setConfig({ ...config, notifications: { ...config.notifications, [key]: e.target.checked } })} /></label>
            ))}
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-xl font-bold text-zinc-900">Routing</h2>
            {Object.entries({ primaryCsm: 'Primary CSM', secondaryCsa: 'Secondary CSA', manager: 'Manager' }).map(([key, label]) => (
              <label key={key} className="mb-3 flex items-center justify-between rounded-xl border border-zinc-100 px-3 py-2 text-sm"><span>{label}</span><input type="checkbox" checked={(config.routing as any)[key]} onChange={(e) => setConfig({ ...config, routing: { ...config.routing, [key]: e.target.checked } })} /></label>
            ))}
            <input value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="Test email recipient" className="mt-3 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
            <div className="mt-4 rounded-xl bg-zinc-50 p-4 text-sm text-zinc-600">Examples: Slack “QBR due for Acme Corp in 3 days”; Email subject “QBR Reminder – Acme Corp”.</div>
          </div>
        </section>
      )}

      {activeTab === 'logs' && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-xl font-bold text-zinc-900">Delivery logs</h2>
          <div className="space-y-3">
            {logs.length === 0 && <p className="text-sm text-zinc-500">No notification attempts recorded yet.</p>}
            {logs.map((log) => <div key={log.id} className="rounded-xl border border-zinc-100 p-3 text-sm"><div className="font-semibold text-zinc-900">{log.channel} · {log.eventType}</div><div className="mt-1 text-zinc-500">{log.status || 'recorded'} → {log.target || 'assigned users'} · {log.createdAt ? new Date(log.createdAt).toLocaleString() : ''}</div><p className="mt-1 text-zinc-600">{log.message}</p></div>)}
          </div>
        </section>
      )}

      <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white disabled:opacity-60"><Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save Integrations & Notifications'}</button>
    </div>
  );
}
