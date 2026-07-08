import { useEffect, useMemo, useState } from 'react';
import { Eye, Plus, Search, Settings2, ShieldCheck, Users } from 'lucide-react';

const defaultPortalConfig = {
  portalName: 'Customer Portal',
  customDomain: '',
  enabledModules: ['Dashboard', 'Account Overview', 'Tickets', 'QBRs', 'Knowledge Base'],
  portalRoles: ['Portal Administrator', 'Customer Manager', 'Read Only'],
};

const PORTAL_MODULES = ['Dashboard', 'Account Overview', 'Tickets', 'QBRs', 'Knowledge Base'];

export default function PortalAdmin() {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [contacts, setContacts] = useState<any[]>([]);
  const [portalUsers, setPortalUsers] = useState<any[]>([]);
  const [portalConfig, setPortalConfig] = useState(defaultPortalConfig);
  const [userForm, setUserForm] = useState({ accountId: '', contactId: '', name: '', email: '', password: '', role: 'Customer Manager' });
  const [message, setMessage] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const load = async () => {
    const [a, u, c] = await Promise.all([
      fetch('/api/accounts').then(r => r.json()),
      fetch('/api/admin/portal-users').then(r => r.json()),
      fetch('/api/admin/portal-config').then(r => r.json()).catch(() => defaultPortalConfig),
    ]);
    if (Array.isArray(a)) setAccounts(a);
    if (Array.isArray(u)) setPortalUsers(u);
    setPortalConfig({ ...defaultPortalConfig, ...(c || {}), enabledModules: (c?.enabledModules || defaultPortalConfig.enabledModules).filter((m: string) => PORTAL_MODULES.includes(m)) });
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!userForm.accountId) {
      setContacts([]);
      return;
    }
    fetch(`/api/accounts/${userForm.accountId}/contacts`)
      .then((res) => res.json())
      .then((data) => setContacts(Array.isArray(data) ? data : []))
      .catch(() => setContacts([]));
  }, [userForm.accountId]);

  const portalUrl = portalConfig.customDomain || `${window.location.origin}/portal`;
  const activeUsers = useMemo(() => portalUsers.filter((user) => user.isActive !== false).length, [portalUsers]);
  const activeAccountIds = useMemo(() => new Set(portalUsers.map((user) => user.accountId)).size, [portalUsers]);
  const filteredUsers = useMemo(() => portalUsers.filter((user) => {
    const text = `${user.name || ''} ${user.email || ''} ${user.accountName || ''} ${user.role || ''}`.toLowerCase();
    const matchesSearch = !userSearch.trim() || text.includes(userSearch.trim().toLowerCase());
    const matchesStatus = statusFilter === 'all' || (statusFilter === 'active' ? user.isActive !== false : user.isActive === false);
    return matchesSearch && matchesStatus;
  }), [portalUsers, userSearch, statusFilter]);

  const savePortalConfig = async () => {
    const res = await fetch('/api/admin/portal-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(portalConfig),
    });
    setMessage(res.ok ? 'Portal navigation saved and will apply immediately.' : 'Unable to save portal configuration.');
  };

  const toggleModule = (module: string) => {
    setPortalConfig((current) => ({
      ...current,
      enabledModules: current.enabledModules.includes(module)
        ? current.enabledModules.filter((item) => item !== module)
        : [...current.enabledModules, module],
    }));
  };

  const chooseContact = (contactId: string) => {
    const contact = contacts.find((item) => item.id === contactId);
    setUserForm({ ...userForm, contactId, name: contact?.name || '', email: contact?.email || '' });
  };

  const createUser = async () => {
    const res = await fetch('/api/admin/portal-users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userForm),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) return setMessage(payload?.error || 'Unable to create portal login.');
    setMessage('Customer login created.');
    setUserForm({ accountId: '', contactId: '', name: '', email: '', password: '', role: 'Customer Manager' });
    setContacts([]);
    load();
  };


  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Platform Configuration</p>
          <h1 className="text-3xl font-bold text-zinc-900">Customer Portal Configuration</h1>
          <p className="mt-1 max-w-3xl text-sm text-zinc-500">Configure the portal navigation and customer access in a simple Notion-style workspace.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/portal" target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 text-sm font-bold text-zinc-700 hover:bg-zinc-50"><Eye className="h-4 w-4" /> Preview Portal</a>
          <button onClick={savePortalConfig} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white hover:bg-primary/90"><Settings2 className="h-4 w-4" /> Save Navigation</button>
        </div>
      </div>

      {message && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{message}</div>}

      <section className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-zinc-200 bg-white p-4"><ShieldCheck className="h-5 w-5 text-primary" /><p className="mt-3 break-all text-lg font-bold text-zinc-900">{portalUrl}</p><p className="text-xs text-zinc-500">Portal URL</p></div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4"><Users className="h-5 w-5 text-primary" /><p className="mt-3 text-lg font-bold text-zinc-900">{activeUsers}</p><p className="text-xs text-zinc-500">Active Users</p></div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4"><ShieldCheck className="h-5 w-5 text-primary" /><p className="mt-3 text-lg font-bold text-zinc-900">{activeAccountIds}</p><p className="text-xs text-zinc-500">Active Accounts</p></div>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-6">
        <h2 className="font-bold text-zinc-900">Portal Navigation Configuration</h2>
        <p className="mt-1 text-sm text-zinc-500">Only production-ready portal modules are available here. Changes apply on the next portal refresh.</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {PORTAL_MODULES.map((module) => <label key={module} className="flex items-center gap-2 rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2 text-sm font-semibold text-zinc-700"><input type="checkbox" checked={portalConfig.enabledModules.includes(module)} onChange={() => toggleModule(module)} />{module}</label>)}
        </div>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-6 space-y-3">
        <h2 className="flex items-center gap-2 font-bold text-zinc-900"><Plus className="h-5 w-5 text-primary" /> Create Customer Login</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <select value={userForm.accountId} onChange={(e) => setUserForm({ accountId: e.target.value, contactId: '', name: '', email: '', password: userForm.password, role: userForm.role })} className="w-full rounded-xl border border-zinc-200 px-4 py-2"><option value="">Select Account</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <select value={userForm.contactId} onChange={(e) => chooseContact(e.target.value)} disabled={!userForm.accountId} className="w-full rounded-xl border border-zinc-200 px-4 py-2 disabled:bg-zinc-50"><option value="">Select Contact</option>{contacts.map((c) => <option key={c.id} value={c.id}>{c.name} {c.email ? `(${c.email})` : ''}</option>)}</select>
          <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })} className="w-full rounded-xl border border-zinc-200 px-4 py-2">{portalConfig.portalRoles.map((role) => <option key={role}>{role}</option>)}</select>
          <input type="password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder="Temporary password" className="w-full rounded-xl border border-zinc-200 px-4 py-2" />
          <input value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} placeholder="Customer name" className="w-full rounded-xl border border-zinc-200 px-4 py-2" />
          <input value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} placeholder="Customer email" className="w-full rounded-xl border border-zinc-200 px-4 py-2" />
        </div>
        <button onClick={createUser} className="rounded-xl bg-primary px-4 py-2 font-bold text-white">Create Login</button>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <h2 className="font-bold text-zinc-900">Portal Users</h2>
          <div className="flex gap-2"><div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" /><input value={userSearch} onChange={(e) => setUserSearch(e.target.value)} placeholder="Search users" className="rounded-xl border border-zinc-200 py-2 pl-9 pr-3 text-sm" /></div><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="all">All</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
        </div>
        <div className="mt-4 space-y-3 md:hidden">
          {filteredUsers.map((u) => <article key={u.id} className="rounded-xl border border-zinc-100 p-3 text-sm"><p className="font-semibold text-zinc-900">{u.name}</p><p className="text-zinc-600">{u.email}</p><p className="mt-1 text-zinc-500">{u.accountName} · {u.role || 'Customer Manager'} · {u.isActive !== false ? 'Active' : 'Inactive'}</p></article>)}
          {filteredUsers.length === 0 && <p className="text-sm text-zinc-500">No portal users found.</p>}
        </div>
        <div className="mt-4 hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs uppercase text-zinc-500"><tr><th className="px-4 py-3">Name</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Account</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th></tr></thead>
            <tbody className="divide-y divide-zinc-100">{filteredUsers.map((u) => <tr key={u.id}><td className="px-4 py-3 font-medium text-zinc-900">{u.name}</td><td className="px-4 py-3">{u.email}</td><td className="px-4 py-3">{u.accountName}</td><td className="px-4 py-3">{u.role || 'Customer Manager'}</td><td className="px-4 py-3">{u.isActive !== false ? 'Active' : 'Inactive'}</td></tr>)}{filteredUsers.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-zinc-500">No portal users found.</td></tr>}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
