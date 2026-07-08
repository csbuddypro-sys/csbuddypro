import { useEffect, useState } from 'react';
import { AlertCircle, Bell, CheckCircle2, ChevronDown, Mail, MessageSquare, Save, Send, Slack } from 'lucide-react';

type Channel = 'slack' | 'email' | 'both';
type IntegrationKey = 'slack' | 'gmail' | 'outlook';

type IntegrationsConfig = {
  slack: { enabled: boolean; workspaceName: string; defaultChannel: string; webhookUrl?: string; webhookUrlConfigured: boolean; botTokenConfigured: boolean };
  gmail: { enabled: boolean; fromEmail: string; appPassword?: string; appPasswordConfigured: boolean };
  outlook: { enabled: boolean; fromEmail: string; appPassword?: string; appPasswordConfigured: boolean; calendarEnabled: boolean };
  notifications: { qbrDue: boolean; renewalDue: boolean; ticketCreated: boolean; ticketEscalation: boolean; healthScoreDrop: boolean; customerFeedback: boolean };
  routing: { primaryCsm: boolean; secondaryCsa: boolean; secondaryCsa2: boolean; manager: boolean; fallbackEmail: string; channelSelection: Channel };
};

type LogRow = { id: string; channel: string; eventType: string; status?: string; target?: string; message?: string; error?: string; createdAt?: string };

const defaults: IntegrationsConfig = {
  slack: { enabled: false, workspaceName: '', defaultChannel: '', webhookUrl: '', webhookUrlConfigured: false, botTokenConfigured: false },
  gmail: { enabled: false, fromEmail: '', appPassword: '', appPasswordConfigured: false },
  outlook: { enabled: false, fromEmail: '', appPassword: '', appPasswordConfigured: false, calendarEnabled: false },
  notifications: { qbrDue: true, renewalDue: true, ticketCreated: true, ticketEscalation: true, healthScoreDrop: true, customerFeedback: true },
  routing: { primaryCsm: true, secondaryCsa: true, secondaryCsa2: true, manager: false, fallbackEmail: '', channelSelection: 'both' },
};

const mergeConfig = (data: any): IntegrationsConfig => ({
  ...defaults,
  ...data,
  slack: { ...defaults.slack, ...(data?.slack || {}), webhookUrl: '' },
  gmail: { ...defaults.gmail, ...(data?.gmail || {}), appPassword: '' },
  outlook: { ...defaults.outlook, ...(data?.outlook || {}), appPassword: '' },
  notifications: { ...defaults.notifications, ...(data?.notifications || {}) },
  routing: { ...defaults.routing, ...(data?.routing || {}) },
});

const emailValid = (value: string) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const slackUrlValid = (value: string) => !value || /^https:\/\/hooks\.slack\.com\/services\//.test(value);

export default function IntegrationsHub() {
  const [activeTab, setActiveTab] = useState<'integrations' | 'notifications' | 'logs'>('integrations');
  const [config, setConfig] = useState<IntegrationsConfig>(defaults);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [status, setStatus] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<IntegrationKey | null>(null);
  const [openGuide, setOpenGuide] = useState<IntegrationKey | null>('slack');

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
      .catch(() => setStatus({ type: 'error', text: 'Unable to load integrations.' }));
    loadLogs();
  }, []);

  const validate = () => {
    if (config.slack.enabled && !config.slack.defaultChannel.trim()) return 'Slack channel name is required.';
    if (config.slack.enabled && !config.slack.webhookUrlConfigured && !config.slack.webhookUrl) return 'Slack webhook URL is required.';
    if (config.slack.enabled && config.slack.webhookUrl && !slackUrlValid(config.slack.webhookUrl)) return 'Slack webhook URL must start with https://hooks.slack.com/services/';
    if (config.gmail.enabled && !emailValid(config.gmail.fromEmail)) return 'Enter a valid Gmail from email.';
    if (config.gmail.enabled && !config.gmail.appPasswordConfigured && !config.gmail.appPassword) return 'Gmail App Password is required.';
    if (config.outlook.enabled && !emailValid(config.outlook.fromEmail)) return 'Enter a valid Outlook from email.';
    if (config.outlook.enabled && !config.outlook.appPasswordConfigured && !config.outlook.appPassword) return 'Outlook App Password is required.';
    if (config.routing.fallbackEmail && !emailValid(config.routing.fallbackEmail)) return 'Enter a valid fallback email for testing.';
    return '';
  };

  const save = async () => {
    const validationError = validate();
    if (validationError) return setStatus({ type: 'error', text: validationError });
    setSaving(true);
    const res = await fetch('/api/admin/integrations', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setStatus({ type: 'error', text: data?.error || 'Invalid credentials or connection failed' });
    setConfig(mergeConfig(data));
    setStatus({ type: 'success', text: 'Settings saved successfully' });
  };

  const sendTest = async (channel: IntegrationKey) => {
    const validationError = validate();
    if (validationError) return setStatus({ type: 'error', text: validationError });
    setTesting(channel);
    const res = await fetch('/api/admin/integrations/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel, to: config.routing.fallbackEmail }),
    });
    const data = await res.json().catch(() => ({}));
    setTesting(null);
    setStatus(res.ok && data?.success ? { type: 'success', text: 'Message sent successfully' } : { type: 'error', text: data?.error || data?.message || 'Invalid credentials or connection failed' });
    loadLogs();
  };

  const guides: Record<IntegrationKey, string[]> = {
    slack: ['Go to Slack → Apps', "Search for 'Incoming Webhooks'", 'Add webhook to your workspace', 'Select a channel', 'Copy webhook URL', 'Paste it here', "Click 'Send Test'"],
    gmail: ['Go to Google Account → Security', 'Enable 2-Step Verification', 'Generate App Password', 'Paste App Password here', "Click 'Send Test'"],
    outlook: ['Use your Office365 email', 'Enable SMTP or connect via Microsoft login', 'Paste credentials or click Connect', 'Test email'],
  };

  const integrationCards = [
    { key: 'slack' as const, title: 'Slack', icon: Slack, help: 'Send alerts to a Slack channel when customer activity needs attention.' },
    { key: 'gmail' as const, title: 'Gmail', icon: Mail, help: 'Send email reminders using your Gmail address and app password.' },
    { key: 'outlook' as const, title: 'Outlook', icon: MessageSquare, help: 'Send email reminders from Microsoft 365; calendar integration can be enabled later.' },
  ];

  const statusClasses = status?.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : status?.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-zinc-200 bg-white text-zinc-600';

  return (
    <div className="space-y-6 pb-12">
      <div className="rounded-3xl border border-primary/10 bg-primary/5 p-6">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Administration</p>
        <h1 className="mt-2 text-3xl font-bold text-zinc-900">Integrations & Notifications</h1>
        <p className="mt-2 max-w-3xl text-base text-zinc-700">Connect your tools to receive alerts, reminders, and customer updates automatically based on account activity.</p>
      </div>

      {status && <div className={`flex items-center gap-2 rounded-xl border p-3 text-sm font-semibold ${statusClasses}`}>{status.type === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}{status.text}</div>}

      <div className="flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm">
        {[
          ['integrations', 'Integrations'],
          ['notifications', 'Notifications'],
          ['logs', 'Logs'],
        ].map(([key, label]) => <button key={key} onClick={() => setActiveTab(key as any)} className={`rounded-xl px-4 py-2 text-sm font-semibold ${activeTab === key ? 'bg-primary text-white' : 'text-zinc-600 hover:bg-zinc-50'}`}>{label}</button>)}
      </div>

      {activeTab === 'integrations' && (
        <section className="grid gap-4 lg:grid-cols-3">
          {integrationCards.map(({ key, title, icon: Icon, help }) => {
            const enabled = config[key].enabled;
            const configured = key === 'slack' ? config.slack.webhookUrlConfigured : config[key].appPasswordConfigured;
            return (
              <div key={key} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-start gap-3"><Icon className="mt-1 h-5 w-5 text-primary" /><div><h2 className="text-xl font-bold text-zinc-900">{title}</h2><p className="mt-1 text-sm text-zinc-500">{help}</p></div></div>
                <label className="mb-4 flex items-center justify-between rounded-xl bg-zinc-50 p-3 text-sm font-semibold text-zinc-700"><span>Enable {title}</span><input type="checkbox" checked={enabled} onChange={(e) => setConfig({ ...config, [key]: { ...config[key], enabled: e.target.checked } })} /></label>
                {enabled && (key === 'slack' ? (
                  <div className="space-y-3">
                    <input value={config.slack.workspaceName} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, workspaceName: e.target.value } })} placeholder="Workspace Name" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                    <input value={config.slack.defaultChannel} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, defaultChannel: e.target.value } })} placeholder="Channel name (#channel)" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                    <input type="password" value={config.slack.webhookUrl || ''} onChange={(e) => setConfig({ ...config, slack: { ...config.slack, webhookUrl: e.target.value } })} placeholder={configured ? 'Webhook URL saved — paste to replace' : 'Webhook URL'} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                  </div>
                ) : (
                  <div className="space-y-3">
                    <input value={config[key].fromEmail} onChange={(e) => setConfig({ ...config, [key]: { ...config[key], fromEmail: e.target.value } })} placeholder="From Email" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                    <input type="password" value={config[key].appPassword || ''} onChange={(e) => setConfig({ ...config, [key]: { ...config[key], appPassword: e.target.value } })} placeholder={configured ? 'App Password saved — paste to replace' : 'App Password'} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                    {key === 'outlook' && <button type="button" className="w-full rounded-xl border border-dashed border-zinc-300 px-3 py-2 text-sm font-semibold text-zinc-600">Connect with Microsoft (future)</button>}
                  </div>
                ))}
                {!enabled && <p className="rounded-xl bg-zinc-50 p-3 text-sm text-zinc-500">Enable {title} to configure the required fields.</p>}
                <button onClick={() => setOpenGuide(openGuide === key ? null : key)} className="mt-4 flex w-full items-center justify-between rounded-xl border border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-700"><span>How to setup</span><ChevronDown className="h-4 w-4" /></button>
                {openGuide === key && <ol className="mt-3 list-decimal space-y-1 rounded-xl bg-zinc-50 p-4 pl-8 text-sm text-zinc-600">{guides[key].map((step) => <li key={step}>{step}</li>)}</ol>}
                <div className="mt-4 flex items-center gap-2 rounded-xl bg-zinc-50 p-3 text-xs text-zinc-600"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> {configured ? `${title} credentials saved` : `${title} not connected yet`}</div>
                <button disabled={!enabled || testing === key} onClick={() => sendTest(key)} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-50"><Send className="h-4 w-4" /> {testing === key ? 'Sending...' : 'Send Test'}</button>
              </div>
            );
          })}
        </section>
      )}

      {activeTab === 'notifications' && (
        <section className="space-y-4">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"><p className="text-sm text-zinc-600">Choose which events trigger notifications and who should receive them.</p></div>
          <div className="grid gap-4 lg:grid-cols-3">
            {[
              ['Customer Lifecycle', { qbrDue: 'QBR Due', renewalDue: 'Renewal Due', healthScoreDrop: 'Health Score Drop' }],
              ['Support', { ticketCreated: 'Ticket Created', ticketEscalation: 'Ticket Escalation' }],
              ['Feedback', { customerFeedback: 'Customer Feedback' }],
            ].map(([group, events]) => <div key={group as string} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold text-zinc-900">{group as string}</h2>{Object.entries(events as Record<string, string>).map(([key, label]) => <label key={key} className="mb-3 flex items-center justify-between rounded-xl border border-zinc-100 px-3 py-2 text-sm"><span>{label}</span><input type="checkbox" checked={(config.notifications as any)[key]} onChange={(e) => setConfig({ ...config, notifications: { ...config.notifications, [key]: e.target.checked } })} /></label>)}</div>)}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold text-zinc-900">Recipients</h2>{Object.entries({ primaryCsm: 'Primary CSM', secondaryCsa: 'Secondary CSA', secondaryCsa2: 'Secondary CSA 2', manager: 'Manager' }).map(([key, label]) => <label key={key} className="mb-3 flex items-center justify-between rounded-xl border border-zinc-100 px-3 py-2 text-sm"><span>{label}</span><input type="checkbox" checked={(config.routing as any)[key]} onChange={(e) => setConfig({ ...config, routing: { ...config.routing, [key]: e.target.checked } })} /></label>)}</div>
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold text-zinc-900">Channels & testing</h2><label className="text-xs font-bold uppercase tracking-wide text-zinc-500">Send via</label><select value={config.routing.channelSelection} onChange={(e) => setConfig({ ...config, routing: { ...config.routing, channelSelection: e.target.value as Channel } })} className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="both">Slack + Email</option><option value="slack">Slack only</option><option value="email">Email only</option></select><label className="mt-4 block text-xs font-bold uppercase tracking-wide text-zinc-500">Fallback Email (for testing)</label><input value={config.routing.fallbackEmail} onChange={(e) => setConfig({ ...config, routing: { ...config.routing, fallbackEmail: e.target.value } })} placeholder="admin@example.com" className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" /><div className="mt-4 rounded-xl bg-zinc-50 p-4 text-sm text-zinc-600">Examples: Slack “QBR due for Acme Corp in 3 days”; Email subject “QBR Reminder – Acme Corp”.</div></div>
          </div>
        </section>
      )}

      {activeTab === 'logs' && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"><h2 className="mb-4 text-xl font-bold text-zinc-900">Delivery logs</h2><div className="hidden overflow-x-auto md:block"><table className="w-full text-left text-sm"><thead className="bg-zinc-50 text-xs uppercase text-zinc-500"><tr><th className="px-4 py-3">Timestamp</th><th className="px-4 py-3">Event</th><th className="px-4 py-3">Channel</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Error message</th></tr></thead><tbody className="divide-y divide-zinc-100">{logs.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-zinc-500">No notification attempts yet. Send a test message to see delivery details here.</td></tr>}{logs.map((log) => <tr key={log.id}><td className="px-4 py-3">{log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}</td><td className="px-4 py-3">{log.eventType}</td><td className="px-4 py-3 capitalize">{log.channel}</td><td className="px-4 py-3">{log.status || 'recorded'}</td><td className="px-4 py-3 text-rose-600">{log.error || (log.status === 'failed' ? log.message : '—')}</td></tr>)}</tbody></table></div><div className="space-y-3 md:hidden">{logs.length === 0 && <p className="text-sm text-zinc-500">No notification attempts yet. Send a test message to see delivery details here.</p>}{logs.map((log) => <article key={log.id} className="rounded-xl border border-zinc-100 p-3 text-sm"><div className="font-semibold text-zinc-900">{log.eventType} · {log.channel}</div><div className="mt-1 text-zinc-500">{log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'} · {log.status || 'recorded'}</div><p className="mt-1 text-rose-600">{log.error || (log.status === 'failed' ? log.message : '')}</p></article>)}</div></section>
      )}

      <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white disabled:opacity-60"><Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Integrations & Notifications'}</button>
    </div>
  );
}
