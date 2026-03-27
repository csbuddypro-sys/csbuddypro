import { useEffect, useState } from 'react';

export default function CustomerFeedbackForm() {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [fields, setFields] = useState<any[]>([]);
  const [form, setForm] = useState<any>({ accountId: '', csat: 5, nps: 8, feedback: '', customData: {} });
  const [shareLink, setShareLink] = useState('');

  useEffect(() => {
    fetch('/api/accounts').then(r => r.json()).then(d => Array.isArray(d) && setAccounts(d));
    fetch('/api/forms/config/customer-feedback').then(r => r.json()).then(d => Array.isArray(d) && setFields(d));
  }, []);

  const submit = async () => {
    await fetch('/api/forms/customer-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    alert('Feedback submitted');
    setForm({ accountId: '', csat: 5, nps: 8, feedback: '', customData: {} });
  };

  const generateShareLink = async () => {
    const res = await fetch('/api/forms/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formType: 'customer-feedback', expiresInDays: 30 }),
    });
    const data = await res.json();
    if (data?.url) setShareLink(`${window.location.origin}${data.url}`);
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-3xl font-bold text-zinc-900">Customer Feedback Form</h1>
        <p className="text-zinc-500 mt-1">Capture CSAT/NPS and qualitative feedback in a structured way.</p>
      </div>
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-5 max-w-3xl">
        <select value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg">
          <option value="">Select account</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 space-y-2">
            <p className="text-xs font-semibold text-zinc-500 uppercase">CSAT (1-5)</p>
            <input type="range" min={1} max={5} value={form.csat} onChange={(e) => setForm({ ...form, csat: Number(e.target.value) })} className="w-full" />
            <p className="text-2xl font-bold text-zinc-900">{form.csat}</p>
          </div>
          <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 space-y-2">
            <p className="text-xs font-semibold text-zinc-500 uppercase">NPS (0-10)</p>
            <input type="range" min={0} max={10} value={form.nps} onChange={(e) => setForm({ ...form, nps: Number(e.target.value) })} className="w-full" />
            <p className="text-2xl font-bold text-zinc-900">{form.nps}</p>
          </div>
        </div>
        <textarea value={form.feedback} onChange={(e) => setForm({ ...form, feedback: e.target.value })} className="w-full px-4 py-3 border border-zinc-200 rounded-lg min-h-28" placeholder="What went well? What should we improve?" />
        {fields.map((f) => (
          <input
            key={f.id}
            placeholder={f.fieldLabel}
            className="w-full px-4 py-2 border border-zinc-200 rounded-lg"
            onChange={(e) => setForm({
              ...form,
              customData: { ...form.customData, [f.fieldKey]: e.target.value },
            })}
          />
        ))}
        <div className="flex gap-3 flex-wrap">
          <button onClick={submit} className="px-4 py-2 bg-primary text-white rounded-lg font-semibold">Submit Feedback</button>
          <button onClick={generateShareLink} className="px-4 py-2 bg-white border border-zinc-200 rounded-lg">Generate Share Link</button>
        </div>
        {shareLink && <input readOnly value={shareLink} className="w-full px-4 py-2 border border-zinc-200 rounded-lg text-sm" />}
      </div>
    </div>
  );
}
