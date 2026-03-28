import { useEffect, useState } from 'react';

const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum'];
const tierRank: Record<string, number> = { Bronze: 1, Silver: 2, Gold: 3, Platinum: 4 };
const buildPreset = (mode: 'conservative' | 'balanced' | 'aggressive') => {
  const map = {
    conservative: {
      Bronze: { taskPriority: 'Low', notificationSeverity: 'info', slaDays: 10 },
      Silver: { taskPriority: 'Medium', notificationSeverity: 'warning', slaDays: 8 },
      Gold: { taskPriority: 'Medium', notificationSeverity: 'warning', slaDays: 5 },
      Platinum: { taskPriority: 'High', notificationSeverity: 'critical', slaDays: 3 },
    },
    balanced: {
      Bronze: { taskPriority: 'Medium', notificationSeverity: 'warning', slaDays: 7 },
      Silver: { taskPriority: 'Medium', notificationSeverity: 'warning', slaDays: 6 },
      Gold: { taskPriority: 'High', notificationSeverity: 'critical', slaDays: 4 },
      Platinum: { taskPriority: 'High', notificationSeverity: 'critical', slaDays: 2 },
    },
    aggressive: {
      Bronze: { taskPriority: 'Medium', notificationSeverity: 'warning', slaDays: 5 },
      Silver: { taskPriority: 'High', notificationSeverity: 'critical', slaDays: 4 },
      Gold: { taskPriority: 'High', notificationSeverity: 'critical', slaDays: 2 },
      Platinum: { taskPriority: 'High', notificationSeverity: 'critical', slaDays: 1 },
    },
  }[mode];
  return TIERS.map((t) => ({ accountTier: t, ...map[t as keyof typeof map] }));
};

export default function PlaybookSetup() {
  const [configs, setConfigs] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const res = await fetch('/api/playbook-config');
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) setConfigs(data.sort((a, b) => (tierRank[a.accountTier] || 99) - (tierRank[b.accountTier] || 99)));
    else {
      setConfigs(buildPreset('balanced'));
    }
  };

  useEffect(() => { load(); }, []);

  const update = (tier: string, key: string, value: any) => {
    setConfigs(configs.map((c) => c.accountTier === tier ? { ...c, [key]: value } : c));
  };

  const save = async () => {
    setSaving(true);
    const res = await fetch('/api/playbook-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ configs }),
    });
    setSaving(false);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err?.error || 'Failed to save playbook config');
      return;
    }
    alert('Playbook configuration saved');
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-3xl font-bold text-zinc-900">Internal Playbook Setup</h1>
        <p className="text-zinc-500 mt-1">Configure escalation SLAs and response intensity by account tier using an industry-standard risk policy matrix.</p>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-4 flex flex-wrap gap-2">
        <button onClick={() => setConfigs(buildPreset('conservative'))} className="px-3 py-2 border border-zinc-200 rounded-lg text-sm">Apply Conservative</button>
        <button onClick={() => setConfigs(buildPreset('balanced'))} className="px-3 py-2 border border-zinc-200 rounded-lg text-sm">Apply Balanced</button>
        <button onClick={() => setConfigs(buildPreset('aggressive'))} className="px-3 py-2 border border-zinc-200 rounded-lg text-sm">Apply Aggressive</button>
        <button onClick={load} className="px-3 py-2 border border-zinc-200 rounded-lg text-sm ml-auto">Reload Saved</button>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="grid grid-cols-4 text-xs uppercase text-zinc-500 font-bold bg-zinc-50 px-4 py-3">
          <div>Tier</div><div>Task Priority</div><div>Notification Severity</div><div>SLA Days (1-30)</div>
        </div>
        <div className="divide-y divide-zinc-100">
          {configs.map((c) => (
            <div key={c.accountTier} className="grid grid-cols-4 items-center px-4 py-3 gap-3">
              <div className="font-semibold text-zinc-900">{c.accountTier}</div>
              <select value={c.taskPriority} onChange={(e) => update(c.accountTier, 'taskPriority', e.target.value)} className="px-2 py-1 border border-zinc-200 rounded">
                <option>Low</option><option>Medium</option><option>High</option>
              </select>
              <select value={c.notificationSeverity} onChange={(e) => update(c.accountTier, 'notificationSeverity', e.target.value)} className="px-2 py-1 border border-zinc-200 rounded">
                <option value="info">info</option><option value="warning">warning</option><option value="critical">critical</option>
              </select>
              <input type="number" min={1} max={30} value={c.slaDays} onChange={(e) => update(c.accountTier, 'slaDays', Number(e.target.value))} className="px-2 py-1 border border-zinc-200 rounded" />
            </div>
          ))}
        </div>
      </div>
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-4 text-sm text-zinc-600">
        <p><span className="font-semibold text-zinc-800">Operational note:</span> these rules control automated task priority, notification severity, and SLA response windows for account-risk automation already running in the platform.</p>
      </div>
      <button disabled={saving} onClick={save} className="px-4 py-2 bg-primary text-white rounded-lg disabled:opacity-50">{saving ? 'Saving…' : 'Save Playbook Rules'}</button>
    </div>
  );
}
