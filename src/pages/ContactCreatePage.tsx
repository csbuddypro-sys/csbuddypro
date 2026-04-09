import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

export default function ContactCreatePage() {
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState<any[]>([]);
  const [personas, setPersonas] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    designation: '',
    personaId: '',
    accountId: '',
    contactType: 'decision_maker',
  });

  useEffect(() => {
    fetch('/api/accounts').then(r => r.json()).then(d => setAccounts(Array.isArray(d) ? d : []));
    fetch('/api/contact-personas').then(r => r.json()).then(d => setPersonas(Array.isArray(d) ? d : []));
  }, []);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const res = await fetch('/api/contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(data?.error || 'Failed to create contact');
    navigate('/contacts');
  };

  return (
    <div className="max-w-3xl mx-auto pb-12 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Create Contact</h1>
          <p className="text-zinc-500 mt-1">Add a new contact and map it to an account.</p>
        </div>
        <Link to="/contacts" className="px-3 py-2 text-sm rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50">Back</Link>
      </div>

      {error && <div className="p-3 text-sm rounded-lg border border-rose-200 bg-rose-50 text-rose-700">{error}</div>}

      <form onSubmit={onSubmit} className="bg-white border border-zinc-200 rounded-2xl shadow-sm p-6 grid md:grid-cols-2 gap-4">
        <label className="space-y-1 md:col-span-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Name</span>
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-zinc-200" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Email</span>
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-zinc-200" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Phone</span>
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-zinc-200" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Designation</span>
          <input value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-zinc-200" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Persona</span>
          <select value={form.personaId} onChange={(e) => setForm({ ...form, personaId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-zinc-200">
            <option value="">Unassigned</option>
            {personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Account</span>
          <select required value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-zinc-200">
            <option value="">Select account</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Contact Role</span>
          <select value={form.contactType} onChange={(e) => setForm({ ...form, contactType: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-zinc-200">
            <option value="decision_maker">Decision Maker</option>
            <option value="champion">Champion</option>
            <option value="billing_contact">Billing Contact</option>
            <option value="technical_admin">Technical Admin</option>
            <option value="end_user_lead">End User Lead</option>
          </select>
        </label>
        <div className="md:col-span-2 flex justify-end gap-2 pt-2">
          <Link to="/contacts" className="px-3 py-2 text-sm rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50">Cancel</Link>
          <button disabled={saving} className="px-3 py-2 text-sm rounded-lg bg-primary text-white disabled:opacity-50">{saving ? 'Saving...' : 'Create Contact'}</button>
        </div>
      </form>
    </div>
  );
}
