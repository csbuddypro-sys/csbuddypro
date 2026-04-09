import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

export default function ContactEditPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [contact, setContact] = useState<any>(null);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [personas, setPersonas] = useState<any[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      const [contactRes, accountsRes, personasRes] = await Promise.all([
        fetch(`/api/contacts/${id}`),
        fetch('/api/accounts'),
        fetch('/api/contact-personas'),
      ]);
      const [contactData, accountsData, personasData] = await Promise.all([
        contactRes.json(),
        accountsRes.json(),
        personasRes.json(),
      ]);
      if (!contactRes.ok) return setError(contactData?.error || 'Failed to load contact');
      setContact(contactData);
      setAccounts(Array.isArray(accountsData) ? accountsData : []);
      setPersonas(Array.isArray(personasData) ? personasData : []);
    };
    load();
  }, [id]);

  const save = async () => {
    const res = await fetch(`/api/contacts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(contact),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to save contact');
    navigate(`/contacts/${id}`);
  };

  if (!contact) return <div className="p-6 text-zinc-500">Loading contact form...</div>;

  return (
    <div className="space-y-6 pb-12">
      <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-zinc-200 p-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-brand-ink">Edit Contact</h1>
        <div className="flex gap-2">
          <Link to={`/contacts/${id}`} className="px-3 py-2 border border-zinc-200 rounded-lg">Cancel</Link>
          <button onClick={save} className="px-3 py-2 bg-primary text-white rounded-lg">Save</button>
        </div>
      </div>
      {error && <div className="mx-4 p-3 text-sm rounded border border-rose-200 bg-rose-50 text-rose-700">{error}</div>}
      <div className="mx-4 bg-white border border-zinc-200 rounded-2xl p-5 grid md:grid-cols-2 gap-4">
        <label className="space-y-1 text-sm"><span>Name</span><input value={contact.name || ''} onChange={(e) => setContact({ ...contact, name: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" /></label>
        <label className="space-y-1 text-sm"><span>Email</span><input value={contact.email || ''} onChange={(e) => setContact({ ...contact, email: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" /></label>
        <label className="space-y-1 text-sm"><span>Phone</span><input value={contact.phone || ''} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" /></label>
        <label className="space-y-1 text-sm"><span>Designation</span><input value={contact.designation || ''} onChange={(e) => setContact({ ...contact, designation: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" /></label>
        <label className="space-y-1 text-sm"><span>Persona</span><select value={contact.personaId || ''} onChange={(e) => setContact({ ...contact, personaId: e.target.value || null })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg"><option value="">Unassigned</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="space-y-1 text-sm"><span>Linked Account</span><select value={contact.accountId} onChange={(e) => setContact({ ...contact, accountId: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="space-y-1 text-sm"><span>Role</span><input value={contact.contactType || ''} onChange={(e) => setContact({ ...contact, contactType: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" /></label>
      </div>
    </div>
  );
}
