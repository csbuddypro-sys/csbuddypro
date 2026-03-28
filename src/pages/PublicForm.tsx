import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

export default function PublicForm() {
  const { token } = useParams();
  const [formType, setFormType] = useState<'sales-handoff' | 'customer-feedback' | 'onboarding-feedback' | 'support-feedback' | 'relationship-feedback' | null>(null);
  const [fields, setFields] = useState<any[]>([]);
  const [form, setForm] = useState<any>({ customData: {} });
  const [status, setStatus] = useState('');

  useEffect(() => {
    fetch(`/api/public/forms/${token}/config`)
      .then(res => res.json())
      .then(data => {
        setFormType(data.formType);
        setFields(data.fields || []);
      })
      .catch(() => setStatus('Unable to load form'));
  }, [token]);

  const submit = async () => {
    const res = await fetch(`/api/public/forms/${token}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    setStatus(res.ok ? 'Submitted successfully' : 'Submission failed');
  };

  return (
    <div className="min-h-screen bg-zinc-50 p-6 flex items-center justify-center">
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 w-full max-w-2xl space-y-4">
        <h1 className="text-2xl font-bold text-zinc-900">
          {formType === 'sales-handoff'
            ? 'Sales → CS Handoff Form'
            : formType === 'onboarding-feedback'
              ? 'Post-Onboarding Feedback Form'
              : formType === 'support-feedback'
                ? 'Customer Support Feedback Form'
                : formType === 'relationship-feedback'
                  ? 'General Relationship Feedback Form'
                  : 'Customer Feedback Form'}
        </h1>
        {(formType === 'customer-feedback' || formType === 'onboarding-feedback' || formType === 'support-feedback' || formType === 'relationship-feedback') && (
          <>
            <input placeholder="Account ID" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, accountId: e.target.value })} />
            {(formType === 'customer-feedback' || formType === 'onboarding-feedback' || formType === 'support-feedback') && (
              <input type="number" min={1} max={5} placeholder="CSAT (1-5)" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, csat: Number(e.target.value) })} />
            )}
            {(formType === 'customer-feedback' || formType === 'relationship-feedback') && (
              <input type="number" min={0} max={10} placeholder="NPS (0-10)" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, nps: Number(e.target.value) })} />
            )}
            {formType === 'onboarding-feedback' && (
              <>
                <input type="number" min={1} max={7} placeholder="Ease of Use / CES (1-7)" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), ces: Number(e.target.value) } })} />
                <select className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), preparedness: e.target.value } })}>
                  <option value="">Preparedness (Yes/No)</option>
                  <option>Yes</option><option>No</option>
                </select>
                <textarea placeholder="Most challenging part of onboarding" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), challenge: e.target.value } })} />
                <textarea placeholder="One thing we could have done differently" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), improvement: e.target.value } })} />
              </>
            )}
            {formType === 'support-feedback' && (
              <>
                <select className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), resolved: e.target.value } })}>
                  <option value="">Issue resolved? (Yes/No)</option>
                  <option>Yes</option><option>No</option>
                </select>
                <input type="number" min={1} max={5} placeholder="Representative Expertise (1-5)" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), expertise: Number(e.target.value) } })} />
                <input type="number" min={1} max={5} placeholder="Response Speed Satisfaction (1-5)" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), speed: Number(e.target.value) } })} />
              </>
            )}
            {formType === 'relationship-feedback' && (
              <>
                <input type="number" min={1} max={5} placeholder="Business Value (1-5)" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), valueScore: Number(e.target.value) } })} />
                <input type="number" min={1} max={5} placeholder="CSM Partnership (1-5)" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), partnership: Number(e.target.value) } })} />
                <textarea placeholder="Feature or service gap" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), productGap: e.target.value } })} />
                <textarea placeholder="Anything else to share" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, customData: { ...(form.customData || {}), finalPulse: e.target.value } })} />
              </>
            )}
            <textarea placeholder="Overall feedback" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, feedback: e.target.value })} />
          </>
        )}
        {formType === 'sales-handoff' && (
          <>
            <input placeholder="Account Name" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, accountName: e.target.value })} />
            <input type="number" placeholder="ARR" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, arr: Number(e.target.value) })} />
            <input type="date" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, renewalDate: e.target.value })} />
            <textarea placeholder="Notes" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </>
        )}
        {fields.map((f) => (
          <input
            key={f.id}
            placeholder={f.fieldLabel}
            className="w-full px-4 py-2 border border-zinc-200 rounded-lg"
            onChange={(e) => setForm({
              ...form,
              customData: { ...(form.customData || {}), [f.fieldKey]: e.target.value },
            })}
          />
        ))}
        <button onClick={submit} className="px-4 py-2 bg-primary text-white rounded-lg">Submit</button>
        {status && <p className="text-sm text-zinc-600">{status}</p>}
      </div>
    </div>
  );
}
