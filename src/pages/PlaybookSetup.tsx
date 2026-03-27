import { useEffect, useState } from 'react';

const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum'];

export default function PlaybookSetup() {
  const [configs, setConfigs] = useState<any[]>([]);

  const load = async () => {
    const res = await fetch('/api/playbook-config');
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) setConfigs(data);
    else {
      setConfigs(TIERS.map((t) => ({
        accountTier: t,
        taskPriority: t === 'Platinum' ? 'High' : t === 'Gold' ? 'High' : 'Medium',
        notificationSeverity: t === 'Platinum' ? 'critical' : 'warning',
        slaDays: t === 'Platinum' ? 2 : t === 'Gold' ? 4 : 7,
      })));
    }
  };

  useEffect(() => { load(); }, []);

  const update = (tier: string, key: string, value: any) => {
    setConfigs(configs.map((c) => c.accountTier === tier ? { ...c, [key]: value } : c));
  };

  const save = async () => {
    await fetch('/api/playbook-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ configs }),
    });
    alert('Playbook config saved');
  };

  return (
    <div className="space-y-6 pb-12">
      <h1 className="text-3xl font-bold text-zinc-900">Internal Playbook Setup</h1>
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="grid grid-cols-4 text-xs uppercase text-zinc-500 font-bold bg-zinc-50 px-4 py-3">
          <div>Tier</div><div>Task Priority</div><div>Notification Severity</div><div>SLA Days</div>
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
              <input type="number" value={c.slaDays} onChange={(e) => update(c.accountTier, 'slaDays', Number(e.target.value))} className="px-2 py-1 border border-zinc-200 rounded" />
            </div>
          ))}
        </div>
      </div>
      <button onClick={save} className="px-4 py-2 bg-primary text-white rounded-lg">Save Playbook Rules</button>
    </div>
  );
}
