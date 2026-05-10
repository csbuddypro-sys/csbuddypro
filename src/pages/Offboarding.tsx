import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

export default function Offboarding() {
  const { accountId } = useParams();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    churnType: 'voluntary',
    churnReason: '',
    goalAchieved: 'partial',
    whatWorked: '',
    whatFailed: '',
    wouldReturn: false,
    rootCause: '',
    missedSignals: '',
    arrLost: '',
    expansionLost: '',
    contractValue: '',
    featureGaps: '',
    competitorName: '',
  });

  const submit = async () => {
    if (!form.churnReason || !form.rootCause || form.arrLost === '') {
      alert('churn_reason, root_cause, and arr_lost are required');
      return;
    }
    setSaving(true);
    const res = await fetch('/api/offboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId, ...form }),
    });
    setSaving(false);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err?.error || 'Failed to complete offboarding');
      return;
    }
    navigate('/churn');
  };

  return (
    <div className="space-y-6 pb-12 max-w-4xl">
      <div>
        <h1 className="text-3xl font-bold text-zinc-900">Offboarding Form</h1>
        <p className="text-zinc-500 mt-1">Complete all sections to close the account lifecycle.</p>
      </div>

      <section className="bg-white rounded-xl border border-zinc-200 p-5 space-y-3">
        <h2 className="font-semibold">1. Churn Details</h2>
        <div className="grid md:grid-cols-2 gap-3">
          <select value={form.churnType} onChange={(e) => setForm({ ...form, churnType: e.target.value })} className="border border-zinc-200 rounded-lg px-3 py-2">
            <option value="voluntary">voluntary</option>
            <option value="involuntary">involuntary</option>
          </select>
          <input placeholder="churn_reason (required)" value={form.churnReason} onChange={(e) => setForm({ ...form, churnReason: e.target.value })} className="border border-zinc-200 rounded-lg px-3 py-2" />
        </div>
      </section>

      <section className="bg-white rounded-xl border border-zinc-200 p-5 space-y-3">
        <h2 className="font-semibold">2. Customer Feedback</h2>
        <div className="grid md:grid-cols-2 gap-3">
          <select value={form.goalAchieved} onChange={(e) => setForm({ ...form, goalAchieved: e.target.value })} className="border border-zinc-200 rounded-lg px-3 py-2">
            <option value="yes">yes</option><option value="partial">partial</option><option value="no">no</option>
          </select>
          <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={form.wouldReturn} onChange={(e) => setForm({ ...form, wouldReturn: e.target.checked })} />would return</label>
          <textarea placeholder="what worked" value={form.whatWorked} onChange={(e) => setForm({ ...form, whatWorked: e.target.value })} className="border border-zinc-200 rounded-lg px-3 py-2 md:col-span-2" />
          <textarea placeholder="what failed" value={form.whatFailed} onChange={(e) => setForm({ ...form, whatFailed: e.target.value })} className="border border-zinc-200 rounded-lg px-3 py-2 md:col-span-2" />
        </div>
      </section>

      <section className="bg-white rounded-xl border border-zinc-200 p-5 space-y-3">
        <h2 className="font-semibold">3. Failure Analysis</h2>
        <input placeholder="root_cause (required)" value={form.rootCause} onChange={(e) => setForm({ ...form, rootCause: e.target.value })} className="w-full border border-zinc-200 rounded-lg px-3 py-2" />
        <textarea placeholder="missed signals" value={form.missedSignals} onChange={(e) => setForm({ ...form, missedSignals: e.target.value })} className="w-full border border-zinc-200 rounded-lg px-3 py-2" />
      </section>

      <section className="bg-white rounded-xl border border-zinc-200 p-5 space-y-3">
        <h2 className="font-semibold">4. Revenue Impact</h2>
        <div className="grid md:grid-cols-3 gap-3">
          <input placeholder="arr_lost (required)" type="number" value={form.arrLost} onChange={(e) => setForm({ ...form, arrLost: e.target.value })} className="border border-zinc-200 rounded-lg px-3 py-2" />
          <input placeholder="expansion_lost" type="number" value={form.expansionLost} onChange={(e) => setForm({ ...form, expansionLost: e.target.value })} className="border border-zinc-200 rounded-lg px-3 py-2" />
          <input placeholder="contract_value" type="number" value={form.contractValue} onChange={(e) => setForm({ ...form, contractValue: e.target.value })} className="border border-zinc-200 rounded-lg px-3 py-2" />
        </div>
      </section>

      <section className="bg-white rounded-xl border border-zinc-200 p-5 space-y-3">
        <h2 className="font-semibold">5. Product Insights</h2>
        <input placeholder="competitor name" value={form.competitorName} onChange={(e) => setForm({ ...form, competitorName: e.target.value })} className="w-full border border-zinc-200 rounded-lg px-3 py-2" />
        <textarea placeholder="feature gaps" value={form.featureGaps} onChange={(e) => setForm({ ...form, featureGaps: e.target.value })} className="w-full border border-zinc-200 rounded-lg px-3 py-2" />
      </section>

      <button disabled={saving} onClick={submit} className="px-5 py-2.5 rounded-lg bg-zinc-900 text-white font-semibold disabled:opacity-60">
        {saving ? 'Submitting...' : 'Complete Offboarding'}
      </button>
    </div>
  );
}
