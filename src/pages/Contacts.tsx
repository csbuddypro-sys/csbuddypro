import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Papa from 'papaparse';
import { Download, Upload, Search, Filter, ArrowUpDown, Plus } from 'lucide-react';

export default function Contacts() {
  const navigate = useNavigate();
  const [contacts, setContacts] = useState<any[]>([]);
  const [personas, setPersonas] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [sortKey, setSortKey] = useState<'name' | 'accountName' | 'contactType' | 'updatedAt'>('updatedAt');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [error, setError] = useState('');

  const fetchContacts = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/contacts');
      const data = await res.json();
      if (Array.isArray(data)) {
        setContacts(data);
        setError('');
      } else setError('Invalid contacts response');
    } catch {
      setError('Unable to fetch contacts. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchContacts(); }, []);
  useEffect(() => {
    fetch('/api/contact-personas')
      .then(r => r.json())
      .then(d => { if (Array.isArray(d)) setPersonas(d); });
  }, []);

  const roleOptions = useMemo(
    () => [...new Set(contacts.map((contact) => contact.contactType).filter(Boolean))],
    [contacts]
  );
  const accountOptions = useMemo(
    () => [...new Set(contacts.map((contact) => contact.accountName).filter(Boolean))],
    [contacts]
  );

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    const filteredContacts = contacts.filter((c) => {
      const matchesSearch = !q || `${c.name} ${c.email || ''} ${c.accountName || ''} ${c.contactType || ''}`.toLowerCase().includes(q);
      const matchesRole = roleFilter === 'all' || c.contactType === roleFilter;
      const matchesAccount = accountFilter === 'all' || c.accountName === accountFilter;
      return matchesSearch && matchesRole && matchesAccount;
    });

    return [...filteredContacts].sort((a, b) => {
      const direction = sortDirection === 'asc' ? 1 : -1;
      switch (sortKey) {
        case 'name':
          return (a.name || '').localeCompare(b.name || '') * direction;
        case 'accountName':
          return (a.accountName || '').localeCompare(b.accountName || '') * direction;
        case 'contactType':
          return (a.contactType || '').localeCompare(b.contactType || '') * direction;
        case 'updatedAt':
        default:
          return ((new Date(a.updatedAt || 0).getTime()) - (new Date(b.updatedAt || 0).getTime())) * direction;
      }
    });
  }, [contacts, query, roleFilter, accountFilter, sortKey, sortDirection]);

  const downloadSample = () => window.open('/api/contacts/sample-csv', '_blank');

  const exportContacts = () => {
    if (contacts.length === 0) return;
    const rows = contacts.map((c) => ({
      'Account Name': c.accountName,
      'Contact Role': c.contactType,
      Persona: c.personaName || '',
      Name: c.name,
      Designation: c.designation || '',
      Email: c.email || '',
      Phone: c.phone || '',
    }));
    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `contacts-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const uploadContacts = async (file: File) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        await fetch('/api/contacts/bulk-upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: results.data }),
        });
        setError('');
        fetchContacts();
      },
    });
  };

  const updatePersona = async (contact: any, personaId: string) => {
    await fetch(`/api/accounts/${contact.accountId}/contacts`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contactId: contact.id, contactType: contact.contactType, name: contact.name, personaId }),
    });
    fetchContacts();
  };

  const deleteContact = async (contact: any) => {
    if (!confirm(`Delete contact "${contact.name}"?`)) return;
    await fetch(`/api/accounts/${contact.accountId}/contacts/${contact.id}`, { method: 'DELETE' });
    fetchContacts();
  };

  return (
    <div className="space-y-8 pb-12">
      {error && <div className="p-3 text-sm rounded-lg border border-rose-200 bg-rose-50 text-rose-700">{error}</div>}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Contacts</h1>
          <p className="text-zinc-500 mt-1">CRM contacts linked to customer accounts.</p>
        </div>
        <div className="flex gap-3">
          <button onClick={() => navigate('/contacts/new')} className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90">
            <Plus className="w-4 h-4" />
            Add Contact
          </button>
          <button onClick={exportContacts} className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50">
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button onClick={downloadSample} className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50">
            <Download className="w-4 h-4" />
            Sample CSV
          </button>
          <label className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 cursor-pointer">
            <Upload className="w-4 h-4" />
            Upload CSV
            <input
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) uploadContacts(file);
              }}
            />
          </label>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-zinc-100 flex flex-col md:flex-row md:items-center gap-3 md:justify-between">
          <div className="relative max-w-md w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search contacts..."
              className="w-full pl-10 pr-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm"
            />
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm">
              <Filter className="w-4 h-4 text-zinc-500" />
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="bg-transparent outline-none text-zinc-700">
                <option value="all">All Roles</option>
                {roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
              </select>
              <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} className="bg-transparent outline-none text-zinc-700">
                <option value="all">All Accounts</option>
                {accountOptions.map((account) => <option key={account} value={account}>{account}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2 px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm">
              <ArrowUpDown className="w-4 h-4 text-zinc-500" />
              <select value={sortKey} onChange={(e) => setSortKey(e.target.value as 'name' | 'accountName' | 'contactType' | 'updatedAt')} className="bg-transparent outline-none text-zinc-700">
                <option value="updatedAt">Updated</option>
                <option value="name">Name</option>
                <option value="accountName">Account</option>
                <option value="contactType">Role</option>
              </select>
              <button className="text-xs font-semibold text-zinc-600 hover:text-zinc-900" onClick={() => setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')}>
                {sortDirection === 'asc' ? 'Asc' : 'Desc'}
              </button>
            </div>
          </div>
        </div>
        <div className="space-y-3 p-3 md:hidden">
          {loading && <div className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500">Loading contacts...</div>}
          {!loading && filtered.length === 0 && <div className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500">No contacts found.</div>}
          {!loading && filtered.map((c) => (
            <article key={c.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-zinc-900">{c.name}</h3>
                  <p className="mt-1 text-sm text-zinc-600">{c.accountName || 'No account'}</p>
                </div>
                <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-1 text-xs font-semibold text-zinc-700">{c.contactType || 'Contact'}</span>
              </div>
              <dl className="mt-4 grid grid-cols-1 gap-2 text-sm">
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Email</dt><dd className="mt-1 break-words text-zinc-800">{c.email || '-'}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Phone</dt><dd className="mt-1 text-zinc-800">{c.phone || '-'}</dd></div>
              </dl>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <button onClick={() => navigate(`/contacts/${c.id}`)} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90">View</button>
                <button onClick={() => navigate(`/contacts/${c.id}/edit`)} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">Edit</button>
                <button onClick={() => deleteContact(c)} className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50">Delete</button>
              </div>
            </article>
          ))}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-zinc-50 text-zinc-500 text-xs uppercase tracking-wider">
                <th className="px-6 py-3">Name</th>
                <th className="px-6 py-3">Role</th>
                <th className="px-6 py-3">Persona</th>
                <th className="px-6 py-3">Account</th>
                <th className="px-6 py-3">Email</th>
                <th className="px-6 py-3">Phone</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {loading && <tr><td className="px-6 py-4 text-sm text-zinc-500" colSpan={7}>Loading...</td></tr>}
              {!loading && filtered.length === 0 && <tr><td className="px-6 py-4 text-sm text-zinc-500" colSpan={7}>No contacts found.</td></tr>}
              {filtered.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-zinc-50" onClick={() => navigate(`/contacts/${c.id}`)}>
                  <td className="px-6 py-4 font-medium text-zinc-900">{c.name}</td>
                  <td className="px-6 py-4 text-zinc-700">{c.contactType}</td>
                  <td className="px-6 py-4 text-zinc-700">
                    <select
                      value={c.personaId || ''}
                      onChange={(e) => updatePersona(c, e.target.value)}
                      className="px-2 py-1 border border-zinc-200 rounded text-xs"
                    >
                      <option value="">Unassigned</option>
                      {personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </td>
                  <td className="px-6 py-4 text-zinc-700">{c.accountName}</td>
                  <td className="px-6 py-4 text-zinc-700">{c.email || '-'}</td>
                  <td className="px-6 py-4 text-zinc-700">{c.phone || '-'}</td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <button onClick={(e) => { e.stopPropagation(); navigate(`/contacts/${c.id}`); }} className="px-2 py-1 text-xs border border-zinc-200 rounded hover:bg-zinc-50">View</button>
                      <button onClick={(e) => { e.stopPropagation(); navigate(`/contacts/${c.id}/edit`); }} className="px-2 py-1 text-xs border border-zinc-200 rounded hover:bg-zinc-50">Edit</button>
                      <button onClick={(e) => { e.stopPropagation(); deleteContact(c); }} className="px-2 py-1 text-xs border border-rose-200 text-rose-600 rounded hover:bg-rose-50">Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
