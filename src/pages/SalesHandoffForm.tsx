import { useEffect, useState } from 'react';

export default function SalesHandoffForm() {
  const [csms, setCsms] = useState<any[]>([]);
  const [fields, setFields] = useState<any[]>([]);
  const [form, setForm] = useState<any>({
    accountName: '',
    status: 'Kickoff Pending',
    tier: 'Gold',
    arr: 0,
    mrr: 0,
    location: '',
    employees: 0,
    billingCycle: '',
    contractSignedDate: '',
    paymentReceivedDate: '',
    subscriptionStartedOn: '',
    anticipatedGoLiveDate: '',
    renewalDate: new Date().toISOString().split('T')[0],
    agreementDocUrl: '',
    phSalesContact: '',
    modulesPurchased: '',
    modulesNotAdopted: '',
    modulesNotAdoptedReason: '',
    suggestedCsmId: '',
    notes: '',
    dealType: 'new',
    customData: {},
  });
  const [shareLink, setShareLink] = useState('');

  useEffect(() => {
    fetch('/api/csm-users').then(r => r.json()).then(d => Array.isArray(d) && setCsms(d));
    fetch('/api/forms/config/sales-handoff').then(r => r.json()).then(d => Array.isArray(d) && setFields(d));
  }, []);

  const submit = async () => {
    await fetch('/api/forms/sales-handoff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    alert('Sales handoff submitted');
  };

  const generateShareLink = async () => {
    const res = await fetch('/api/forms/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formType: 'sales-handoff', expiresInDays: 30 }),
    });
    const data = await res.json();
    if (data?.url) setShareLink(`${window.location.origin}${data.url}`);
  };

  return (
    <div className="space-y-6 pb-12">
      <h1 className="text-3xl font-bold text-zinc-900">Sales → CS Handoff Form</h1>
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-4 max-w-3xl">
        <input value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} placeholder="Customer / Account name" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <select value={form.dealType} onChange={(e) => setForm({ ...form, dealType: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg">
          <option value="new">New Customer</option>
          <option value="upsell">Upsell</option>
          <option value="cross_sell">Cross Sell</option>
        </select>
        <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg">
          <option>Kickoff Pending</option>
          <option>Onboarding in Progress</option>
          <option>Kickoff Done</option>
          <option>Go-Live Pending</option>
          <option>Live</option>
          <option>Upsell / Cross-sell Opportunity</option>
        </select>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs font-semibold text-zinc-500 uppercase">ARR</label><input type="number" value={form.arr} onChange={(e) => setForm({ ...form, arr: Number(e.target.value) })} placeholder="ARR" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" /></div>
          <div><label className="text-xs font-semibold text-zinc-500 uppercase">MRR</label><input type="number" value={form.mrr} onChange={(e) => setForm({ ...form, mrr: Number(e.target.value) })} placeholder="MRR" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <input type="text" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Location" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
          <div><label className="text-xs font-semibold text-zinc-500 uppercase">Total Employees</label><input type="number" value={form.employees} onChange={(e) => setForm({ ...form, employees: Number(e.target.value) })} placeholder="Total Employees" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" /></div>
        </div>
        <label className="text-xs font-semibold text-zinc-500 uppercase">Billing Cycle</label>
        <select value={form.billingCycle} onChange={(e) => setForm({ ...form, billingCycle: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg">
          <option value="">Billing Cycle</option>
          <option>Monthly</option>
          <option>Quarterly</option>
          <option>Half Yearly</option>
          <option>Yearly</option>
        </select>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs font-semibold text-zinc-500 uppercase">Contract Signed Date</label><input type="date" value={form.contractSignedDate} onChange={(e) => setForm({ ...form, contractSignedDate: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg" /></div>
          <div><label className="text-xs font-semibold text-zinc-500 uppercase">Payment Received Date</label><input type="date" value={form.paymentReceivedDate} onChange={(e) => setForm({ ...form, paymentReceivedDate: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg" /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs font-semibold text-zinc-500 uppercase">Subscription Started On</label><input type="date" value={form.subscriptionStartedOn} onChange={(e) => setForm({ ...form, subscriptionStartedOn: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg" /></div>
          <div><label className="text-xs font-semibold text-zinc-500 uppercase">Anticipated Go Live Date</label><input type="date" value={form.anticipatedGoLiveDate} onChange={(e) => setForm({ ...form, anticipatedGoLiveDate: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg" /></div>
        </div>
        <div><label className="text-xs font-semibold text-zinc-500 uppercase">Renewal Date</label><input type="date" value={form.renewalDate} onChange={(e) => setForm({ ...form, renewalDate: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg" /></div>
        <input value={form.agreementDocUrl} onChange={(e) => setForm({ ...form, agreementDocUrl: e.target.value })} placeholder="Agreement Doc URL" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <input value={form.phSalesContact} onChange={(e) => setForm({ ...form, phSalesContact: e.target.value })} placeholder="Sales Contact" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <input value={form.modulesPurchased} onChange={(e) => setForm({ ...form, modulesPurchased: e.target.value })} placeholder="Modules Purchased" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <input value={form.modulesNotAdopted} onChange={(e) => setForm({ ...form, modulesNotAdopted: e.target.value })} placeholder="Modules Not Adopted" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <input value={form.modulesNotAdoptedReason} onChange={(e) => setForm({ ...form, modulesNotAdoptedReason: e.target.value })} placeholder="Modules Not Adopted Reason" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <select value={form.suggestedCsmId} onChange={(e) => setForm({ ...form, suggestedCsmId: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg">
          <option value="">Suggest CSM (Admin will assign)</option>
          {csms.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Handoff notes" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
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
        <div className="flex gap-3">
          <button onClick={submit} className="px-4 py-2 bg-primary text-white rounded-lg">Submit Handoff</button>
          <button onClick={generateShareLink} className="px-4 py-2 bg-white border border-zinc-200 rounded-lg">Generate Share Link</button>
        </div>
        {shareLink && <input readOnly value={shareLink} className="w-full px-4 py-2 border border-zinc-200 rounded-lg text-sm" />}
      </div>
    </div>
  );
}
