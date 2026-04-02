import { useEffect, useState } from 'react';

export default function PortalAdmin() {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [portalUsers, setPortalUsers] = useState<any[]>([]);
  const [links, setLinks] = useState<any[]>([]);
  const [userForm, setUserForm] = useState({ accountId: '', name: '', email: '', password: '' });
  const [linkForm, setLinkForm] = useState({ label: '', url: '' });

  const load = async () => {
    const [a, u, l] = await Promise.all([
      fetch('/api/accounts').then(r => r.json()),
      fetch('/api/admin/portal-users').then(r => r.json()),
      fetch('/api/admin/portal-quick-links').then(r => r.json()),
    ]);
    if (Array.isArray(a)) setAccounts(a);
    if (Array.isArray(u)) setPortalUsers(u);
    if (Array.isArray(l)) setLinks(l);
  };

  useEffect(() => { load(); }, []);

  const createUser = async () => {
    await fetch('/api/admin/portal-users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userForm),
    });
    setUserForm({ accountId: '', name: '', email: '', password: '' });
    load();
  };

  const createLink = async () => {
    await fetch('/api/admin/portal-quick-links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(linkForm),
    });
    setLinkForm({ label: '', url: '' });
    load();
  };

  return (
    <div className="space-y-8 pb-12">
      <h1 className="text-3xl font-bold text-zinc-900">Customer Portal Admin</h1>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6">
        <h2 className="font-bold">Customer Portal Login URL</h2>
        <p className="text-sm text-zinc-500 mt-1">Share this link with customers to access portal login.</p>
        <a href="/portal" target="_blank" rel="noopener noreferrer" className="inline-block mt-3 text-primary underline">
          {window.location.origin}/portal
        </a>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-3">
        <h2 className="font-bold">Create Customer Login</h2>
        <select value={userForm.accountId} onChange={(e) => setUserForm({ ...userForm, accountId: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg">
          <option value="">Select account</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <input value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} placeholder="Customer name" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <input value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} placeholder="Customer email" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <input type="password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder="Temporary password" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <button onClick={createUser} className="px-4 py-2 bg-primary text-white rounded-lg">Create Login</button>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-3">
        <h2 className="font-bold">Quick Links (Self Help)</h2>
        <input value={linkForm.label} onChange={(e) => setLinkForm({ ...linkForm, label: e.target.value })} placeholder="Label" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <input value={linkForm.url} onChange={(e) => setLinkForm({ ...linkForm, url: e.target.value })} placeholder="https://..." className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <button onClick={createLink} className="px-4 py-2 bg-primary text-white rounded-lg">Add Link</button>
        <div className="space-y-2 pt-3">
          {links.map((l) => <div key={l.id} className="text-sm text-zinc-700">{l.label} — {l.url}</div>)}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6">
        <h2 className="font-bold mb-3">Portal Users</h2>
        <div className="space-y-2">
          {portalUsers.map((u) => <div key={u.id} className="text-sm text-zinc-700">{u.name} ({u.email}) • {u.accountName}</div>)}
        </div>
      </div>
    </div>
  );
}
