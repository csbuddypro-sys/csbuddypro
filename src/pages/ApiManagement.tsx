import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Copy, KeyRound, RefreshCw, ShieldCheck, Trash2, Activity, Plus, RadioTower, BarChart3, AlertTriangle } from 'lucide-react';

const PERMISSION_OPTIONS = [
  { value: 'accounts:read', label: 'Read Accounts' },
  { value: 'accounts:create', label: 'Create Accounts' },
  { value: 'accounts:update', label: 'Update Accounts' },
  { value: 'accounts:delete', label: 'Delete Accounts' },
  { value: 'contacts:read', label: 'Read Contacts' },
  { value: 'contacts:create', label: 'Create Contacts' },
  { value: 'contacts:update', label: 'Update Contacts' },
  { value: 'contacts:delete', label: 'Delete Contacts' },
  { value: 'dashboard:read', label: 'Read Dashboard Data' },
  { value: 'health:read', label: 'Read Health Scores' },
  { value: 'kb:read', label: 'Read Knowledge Base' },
  { value: 'kb:write', label: 'Write Knowledge Base' },
  { value: 'reports:read', label: 'Read Reports' },
];

const API_DOC_GROUPS = [
  { name: 'Accounts', endpoints: ['GET /api/public/accounts', 'GET /api/public/accounts/:id'] },
  { name: 'Contacts', endpoints: ['GET /api/contacts', 'POST /api/contacts'] },
  { name: 'Lifecycle', endpoints: ['GET /api/status-framework', 'GET /api/master-data/values?typeKey=account.lifecycle_stage'] },
  { name: 'Health Scores', endpoints: ['GET /api/accounts/:id/health-breakdown'] },
  { name: 'Knowledge Base', endpoints: ['GET /api/knowledge-base', 'GET /api/knowledge-base/suggest'] },
  { name: 'Dashboards', endpoints: ['GET /api/dashboard'] },
];

const WEBHOOK_EVENTS = [
  'Account Created',
  'Account Updated',
  'Contact Created',
  'Health Score Changed',
  'Renewal Due',
  'Churn Risk Triggered',
  'Knowledge Base Article Published',
];

export default function ApiManagement({ initialSection }: { initialSection?: string } = {}) {
  const [keys, setKeys] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [permissions, setPermissions] = useState<string[]>(['accounts:read']);
  const [newKey, setNewKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeSection, setActiveSection] = useState(initialSection === 'webhooks' ? 'webhooks' : 'api-keys');

  const activeKeys = useMemo(() => keys.filter((key) => key.status === 'active').length, [keys]);
  const totalRequests = useMemo(() => keys.reduce((sum, key) => sum + Number(key.usageCount || 0), 0), [keys]);
  const failedRequests = useMemo(() => keys.reduce((sum, key) => sum + (key.requests || []).filter((request: any) => Number(request.statusCode || 0) >= 400).length, 0), [keys]);
  const topEndpoints = useMemo(() => {
    const counts = new Map<string, number>();
    keys.flatMap((key) => key.requests || []).forEach((request: any) => {
      const endpoint = `${request.method || 'GET'} ${request.path || '/'}`;
      counts.set(endpoint, (counts.get(endpoint) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [keys]);

  const load = async () => {
    setLoading(true);
    try {
      const [keysRes, accountsRes] = await Promise.all([fetch('/api/api-keys'), fetch('/api/accounts')]);
      const keysData = await keysRes.json();
      const accountData = await accountsRes.json();
      if (!keysRes.ok) throw new Error(keysData?.error || 'Failed to load API keys');
      setKeys(Array.isArray(keysData) ? keysData : []);
      setAccounts(Array.isArray(accountData) ? accountData : []);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Unable to load API management data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (initialSection === 'webhooks') setActiveSection('webhooks');
  }, [initialSection]);

  const togglePermission = (permission: string) => {
    setPermissions((current) => current.includes(permission)
      ? current.filter((item) => item !== permission)
      : [...current, permission]);
  };

  const createKey = async () => {
    if (!name.trim()) return setError('Name your API key before creating it.');
    const res = await fetch('/api/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, accountId: accountId || null, permissions }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data?.error || 'Failed to create API key');
    setNewKey(data.key);
    setName('');
    setAccountId('');
    setPermissions(['accounts:read']);
    load();
  };

  const regenerateKey = async (id: string) => {
    if (!confirm('Regenerate this API key? The old key will stop working immediately.')) return;
    const res = await fetch(`/api/api-keys/${id}/regenerate`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) return setError(data?.error || 'Failed to regenerate API key');
    setNewKey(data.key);
    load();
  };

  const revokeKey = async (id: string) => {
    if (!confirm('Revoke this API key?')) return;
    const res = await fetch(`/api/api-keys/${id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to revoke API key');
    load();
  };

  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value);
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Module</p>
          <h1 className="text-3xl font-bold text-zinc-900">Integrations & API</h1>
          <p className="mt-1 max-w-2xl text-sm text-zinc-500">
            Manage API keys, webhooks, logs, analytics, and documentation from one integration workspace.
          </p>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      <div className="flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm">
        {[
          ['api-keys', 'API Keys'],
          ['webhooks', 'Webhooks'],
          ['logs', 'Logs & Analytics'],
          ['docs', 'Documentation'],
        ].map(([key, label]) => (
          <button key={key} onClick={() => setActiveSection(key)} className={`rounded-xl px-4 py-2 text-sm font-bold transition ${activeSection === key ? 'bg-primary text-white' : 'text-zinc-600 hover:bg-zinc-50'}`}>{label}</button>
        ))}
      </div>

      {newKey && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-sm font-bold text-emerald-900">Copy this API key now. It will not be shown again.</p>
          <div className="mt-3 flex flex-col gap-2 rounded-xl bg-white p-3 sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 break-all text-xs text-zinc-800">{newKey}</code>
            <button onClick={() => copy(newKey)} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white">
              <Copy className="h-4 w-4" /> Copy
            </button>
          </div>
        </div>
      )}

      {activeSection === 'logs' && <div className="grid gap-4 md:grid-cols-5">
        {[
          { label: 'Active API Keys', value: activeKeys, icon: ShieldCheck, color: 'text-emerald-600' },
          { label: 'API Calls Today', value: totalRequests, icon: Activity, color: 'text-blue-600' },
          { label: 'API Calls This Month', value: totalRequests, icon: BarChart3, color: 'text-primary' },
          { label: 'Failed Requests', value: failedRequests, icon: AlertTriangle, color: 'text-rose-600' },
          { label: 'Webhook Deliveries', value: 0, icon: RadioTower, color: 'text-violet-600' },
        ].map((metric) => (
          <div key={metric.label} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <metric.icon className={`h-5 w-5 ${metric.color}`} />
            <p className="mt-3 text-2xl font-bold text-zinc-900">{metric.value}</p>
            <p className="text-xs text-zinc-500">{metric.label}</p>
          </div>
        ))}
      </div>}

      {activeSection === 'api-keys' && <div className="grid gap-6 xl:grid-cols-[minmax(320px,420px)_1fr]">
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900"><Plus className="h-5 w-5 text-primary" /> Create API Key</h2>
          <div className="mt-5 space-y-4">
            <label className="block space-y-1">
              <span className="text-xs font-bold uppercase tracking-wide text-zinc-500">Key name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="HubSpot sync key" className="w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold uppercase tracking-wide text-zinc-500">Account scope</span>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm">
                <option value="">All accessible accounts</option>
                {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
              </select>
            </label>
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-zinc-500">Permissions</p>
              <div className="grid gap-2">
                {PERMISSION_OPTIONS.map((permission) => (
                  <label key={permission.value} className="flex items-center gap-2 rounded-xl border border-zinc-100 bg-zinc-50 px-3 py-2 text-sm">
                    <input type="checkbox" checked={permissions.includes(permission.value)} onChange={() => togglePermission(permission.value)} />
                    {permission.label}
                  </label>
                ))}
              </div>
            </div>
            <button onClick={createKey} className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white hover:bg-primary/90">Create API Key</button>
          </div>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
          <div className="border-b border-zinc-100 p-5">
            <h2 className="text-lg font-bold text-zinc-900">Keys & Requests</h2>
            <p className="text-xs text-zinc-500">Use `x-api-key` or `Authorization: Bearer` against `/api/public/accounts`.</p>
          </div>
          {loading ? <div className="p-8 text-sm text-zinc-500">Loading API keys…</div> : (
            <div className="divide-y divide-zinc-100">
              {keys.length === 0 ? <div className="p-8 text-center text-sm text-zinc-500">No API keys created yet.</div> : keys.map((key) => (
                <div key={key.id} className="p-5">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold text-zinc-900">{key.name}</p>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${key.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-500'}`}>{key.status}</span>
                      </div>
                      <p className="mt-1 break-all text-xs text-zinc-500">Prefix: {key.prefix} • Scope: {key.accountName || 'All accounts'}</p>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {key.permissions.map((permission: string) => <span key={permission} className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">{permission}</span>)}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => regenerateKey(key.id)} className="inline-flex h-9 items-center gap-1 rounded-lg border border-zinc-200 px-3 text-xs font-semibold hover:bg-zinc-50"><RefreshCw className="h-3.5 w-3.5" /> Regenerate</button>
                      <button onClick={() => revokeKey(key.id)} disabled={key.status !== 'active'} className="inline-flex h-9 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /> Revoke</button>
                    </div>
                  </div>
                  <div className="mt-4 rounded-xl bg-zinc-50 p-3">
                    <p className="text-xs font-bold uppercase tracking-wide text-zinc-500">Recent requests ({key.usageCount || 0})</p>
                    <div className="mt-2 space-y-1">
                      {key.requests?.length ? key.requests.map((request: any) => (
                        <div key={request.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
                          <span className="font-mono">{request.method} {request.path}</span>
                          <span>{request.statusCode} • {new Date(request.timestamp).toLocaleString()}</span>
                        </div>
                      )) : <p className="text-xs text-zinc-400">No requests tracked yet.</p>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>}

      <div className="grid gap-6">
        {activeSection === 'docs' && <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900"><BookOpen className="h-5 w-5 text-primary" /> Documentation & Explorer</h2>
          <p className="mt-1 text-xs text-zinc-500">Business-object API groups with sample endpoints. OpenAPI remains available in <code>docs/openapi.yaml</code>.</p>
          <div className="mt-4 space-y-3">
            {API_DOC_GROUPS.map((group) => (
              <div key={group.name} className="rounded-xl border border-zinc-100 bg-zinc-50 p-3">
                <p className="text-sm font-bold text-zinc-900">{group.name}</p>
                <div className="mt-2 space-y-1">
                  {group.endpoints.map((endpoint) => <code key={endpoint} className="block rounded-lg bg-white px-2 py-1 text-[11px] text-zinc-600">{endpoint}</code>)}
                </div>
              </div>
            ))}
          </div>
        </section>}

        {activeSection === 'webhooks' && <section id="webhooks" className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900"><RadioTower className="h-5 w-5 text-primary" /> Webhooks</h2>
          <p className="mt-1 text-xs text-zinc-500">Supported event catalog for the upcoming delivery configuration workflow.</p>
          <div className="mt-4 grid gap-2">
            {WEBHOOK_EVENTS.map((event) => (
              <div key={event} className="flex items-center justify-between rounded-xl border border-zinc-100 bg-zinc-50 px-3 py-2 text-sm">
                <span className="font-semibold text-zinc-700">{event}</span>
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">Planned</span>
              </div>
            ))}
          </div>
        </section>}

        {activeSection === 'logs' && <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900"><BarChart3 className="h-5 w-5 text-primary" /> Logs & Analytics</h2>
          <p className="mt-1 text-xs text-zinc-500">Track usage, error rates, top endpoints, and response-time readiness from request logs.</p>
          <div className="mt-4 space-y-2">
            {topEndpoints.length ? topEndpoints.map(([endpoint, count]) => (
              <div key={endpoint} className="flex items-center justify-between rounded-xl bg-zinc-50 px-3 py-2 text-xs">
                <span className="font-mono text-zinc-600">{endpoint}</span>
                <span className="font-bold text-zinc-900">{count}</span>
              </div>
            )) : <p className="rounded-xl bg-zinc-50 p-3 text-sm text-zinc-500">No tracked endpoints yet. Requests will appear after API keys are used.</p>}
          </div>
        </section>}
      </div>
    </div>
  );
}
