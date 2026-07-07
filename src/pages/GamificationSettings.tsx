import { useEffect, useState } from 'react';
import { Save, Trophy } from 'lucide-react';

const POINT_FIELDS = [
  ['qbrCompletedBeforeDue', 'QBR completed before due date'],
  ['qbrCompletedOnDue', 'QBR completed on due date'],
  ['qbrCompletedWithinThreeDays', 'QBR completed within 3 days delay'],
  ['qbrCompletedAfterThreeDays', 'QBR completed after 3 days'],
  ['qbrMonthlyCoverageBonus', '100% monthly QBR coverage bonus'],
  ['healthImproved', 'Health improved'],
  ['healthDropped', 'Health dropped'],
  ['ticketResolvedWithinSla', 'Ticket resolved within SLA'],
  ['ticketEscalated', 'Ticket escalated'],
  ['renewalSaved', 'Renewal saved'],
  ['customerChurned', 'Customer churned'],
];

export default function GamificationSettings() {
  const [config, setConfig] = useState<any>({});
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/admin/gamification-config')
      .then((res) => res.json())
      .then(setConfig)
      .catch(() => setMessage('Failed to load gamification settings.'));
  }, []);

  const save = async () => {
    setSaving(true);
    const res = await fetch('/api/admin/gamification-config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMessage(data?.error || 'Failed to save gamification settings.');
    setConfig(data);
    setMessage('Gamification settings saved.');
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-primary">Admin Panel</p>
            <h1 className="flex items-center gap-2 text-3xl font-bold text-zinc-900"><Trophy className="h-7 w-7 text-amber-500" /> Gamification Settings</h1>
            <p className="mt-1 max-w-2xl text-sm text-zinc-500">Configure transparent point rules for QBR completion, health movement, ticket handling, renewal saves, and churn penalties.</p>
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2 text-sm font-semibold text-zinc-700">
            <input type="checkbox" checked={config.enabled !== false} onChange={(e) => setConfig({ ...config, enabled: e.target.checked })} />
            Gamification enabled
          </label>
        </div>
      </div>

      {message && <div className="rounded-xl border border-zinc-200 bg-white p-3 text-sm text-zinc-700">{message}</div>}

      <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-zinc-900">Point Rules</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {POINT_FIELDS.map(([key, label]) => (
            <label key={key} className="block rounded-xl border border-zinc-100 bg-zinc-50 p-4">
              <span className="text-sm font-semibold text-zinc-700">{label}</span>
              <input
                type="number"
                value={config[key] ?? 0}
                onChange={(e) => setConfig({ ...config, [key]: Number(e.target.value) })}
                className="mt-2 w-full rounded-lg border border-zinc-200 px-3 py-2"
              />
            </label>
          ))}
        </div>
        <button onClick={save} disabled={saving} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 font-bold text-white disabled:opacity-60">
          <Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save Rules'}
        </button>
      </section>
    </div>
  );
}
