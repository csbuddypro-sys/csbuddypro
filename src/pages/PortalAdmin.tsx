import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Eye, Link as LinkIcon, Palette, Plus, Send, Settings2, ShieldCheck, Ticket, Users } from 'lucide-react';

const defaultPortalConfig = {
  portalName: 'Customer Portal',
  logoUrl: '',
  faviconUrl: '',
  loginBannerUrl: '',
  welcomeMessage: 'Welcome to your customer success portal.',
  primaryColor: '#2563eb',
  secondaryColor: '#14b8a6',
  buttonStyle: 'rounded',
  typography: 'Inter',
  cardStyle: 'soft',
  customDomain: '',
  enabledModules: ['Dashboard', 'Account Overview', 'Tickets', 'Knowledge Base'],
  portalRoles: ['Portal Administrator', 'Customer Manager', 'Read Only'],
  escalationContacts: [
    { role: 'Customer Success Manager', name: '', email: '', phone: '' },
    { role: 'Escalation Manager', name: '', email: '', phone: '' },
    { role: 'Support Lead', name: '', email: '', phone: '' },
  ],
};

const PORTAL_MODULES = ['Dashboard', 'Account Overview', 'Contacts', 'Success Plans', 'Goals', 'Tasks', 'QBRs', 'Tickets', 'Knowledge Base', 'Forms', 'Reports', 'Product Updates'];
const RESOURCE_CATEGORIES = ['Documentation', 'Videos', 'Loom Recordings', 'Webinars', 'Product Roadmaps', 'Release Notes', 'External Links'];

export default function PortalAdmin() {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [portalUsers, setPortalUsers] = useState<any[]>([]);
  const [links, setLinks] = useState<any[]>([]);
  const [portalConfig, setPortalConfig] = useState(defaultPortalConfig);
  const [userForm, setUserForm] = useState({ accountId: '', name: '', email: '', password: '', role: 'Customer Manager' });
  const [linkForm, setLinkForm] = useState({ label: '', url: '', category: 'Documentation', description: '', icon: 'link' });
  const [message, setMessage] = useState('');

  const load = async () => {
    const [a, u, l, c] = await Promise.all([
      fetch('/api/accounts').then(r => r.json()),
      fetch('/api/admin/portal-users').then(r => r.json()),
      fetch('/api/admin/portal-quick-links').then(r => r.json()),
      fetch('/api/admin/portal-config').then(r => r.json()).catch(() => defaultPortalConfig),
    ]);
    if (Array.isArray(a)) setAccounts(a);
    if (Array.isArray(u)) setPortalUsers(u);
    if (Array.isArray(l)) setLinks(l);
    setPortalConfig({ ...defaultPortalConfig, ...(c || {}) });
  };

  useEffect(() => { load(); }, []);

  const portalUrl = portalConfig.customDomain || `${window.location.origin}/portal`;
  const activeUsers = useMemo(() => portalUsers.filter((user) => user.isActive !== false).length, [portalUsers]);
  const activeAccountIds = useMemo(() => new Set(portalUsers.map((user) => user.accountId)).size, [portalUsers]);

  const savePortalConfig = async () => {
    const res = await fetch('/api/admin/portal-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(portalConfig),
    });
    setMessage(res.ok ? 'Portal configuration saved.' : 'Unable to save portal configuration.');
  };

  const toggleModule = (module: string) => {
    setPortalConfig((current) => ({
      ...current,
      enabledModules: current.enabledModules.includes(module)
        ? current.enabledModules.filter((item) => item !== module)
        : [...current.enabledModules, module],
    }));
  };

  const createUser = async () => {
    await fetch('/api/admin/portal-users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userForm),
    });
    setUserForm({ accountId: '', name: '', email: '', password: '', role: 'Customer Manager' });
    load();
  };

  const createLink = async () => {
    await fetch('/api/admin/portal-quick-links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...linkForm, label: linkForm.label, url: linkForm.url }),
    });
    setLinkForm({ label: '', url: '', category: 'Documentation', description: '', icon: 'link' });
    load();
  };

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Platform Configuration</p>
          <h1 className="text-3xl font-bold text-zinc-900">Customer Portal Configuration</h1>
          <p className="mt-1 max-w-3xl text-sm text-zinc-500">Manage portal branding, users, roles, navigation, resources, and self-service customer success experiences without removing existing portal login and quick-link functionality.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/portal" target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 text-sm font-bold text-zinc-700 hover:bg-zinc-50"><Eye className="h-4 w-4" /> Preview Portal</a>
          <button onClick={savePortalConfig} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white hover:bg-primary/90"><Settings2 className="h-4 w-4" /> Save Configuration</button>
        </div>
      </div>

      {message && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{message}</div>}

      <section className="grid gap-4 md:grid-cols-3 xl:grid-cols-6">
        {[
          ['Portal URL', portalUrl, LinkIcon],
          ['Active Users', activeUsers, Users],
          ['Active Accounts', activeAccountIds, ShieldCheck],
          ['Open Tickets', 'See Tickets', Ticket],
          ['KB Usage', 'Tracked', BarChart3],
          ['Portal Analytics', 'Ready', BarChart3],
        ].map(([label, value, Icon]: any) => (
          <div key={label} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            <Icon className="h-5 w-5 text-primary" />
            <p className="mt-3 break-all text-lg font-bold text-zinc-900">{value}</p>
            <p className="text-xs text-zinc-500">{label}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900"><Palette className="h-5 w-5 text-primary" /> Branding & Theme</h2>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <input value={portalConfig.portalName} onChange={(e) => setPortalConfig({ ...portalConfig, portalName: e.target.value })} placeholder="Portal name" className="rounded-xl border border-zinc-200 px-4 py-3 text-sm" />
            <input value={portalConfig.customDomain} onChange={(e) => setPortalConfig({ ...portalConfig, customDomain: e.target.value })} placeholder="portal.customer.com" className="rounded-xl border border-zinc-200 px-4 py-3 text-sm" />
            <input value={portalConfig.logoUrl} onChange={(e) => setPortalConfig({ ...portalConfig, logoUrl: e.target.value })} placeholder="Portal logo URL" className="rounded-xl border border-zinc-200 px-4 py-3 text-sm" />
            <input value={portalConfig.faviconUrl} onChange={(e) => setPortalConfig({ ...portalConfig, faviconUrl: e.target.value })} placeholder="Favicon URL" className="rounded-xl border border-zinc-200 px-4 py-3 text-sm" />
            <input value={portalConfig.loginBannerUrl} onChange={(e) => setPortalConfig({ ...portalConfig, loginBannerUrl: e.target.value })} placeholder="Login banner URL" className="rounded-xl border border-zinc-200 px-4 py-3 text-sm" />
            <input value={portalConfig.typography} onChange={(e) => setPortalConfig({ ...portalConfig, typography: e.target.value })} placeholder="Typography" className="rounded-xl border border-zinc-200 px-4 py-3 text-sm" />
            <input type="color" value={portalConfig.primaryColor} onChange={(e) => setPortalConfig({ ...portalConfig, primaryColor: e.target.value })} className="h-12 rounded-xl border border-zinc-200 p-1" />
            <input type="color" value={portalConfig.secondaryColor} onChange={(e) => setPortalConfig({ ...portalConfig, secondaryColor: e.target.value })} className="h-12 rounded-xl border border-zinc-200 p-1" />
            <textarea value={portalConfig.welcomeMessage} onChange={(e) => setPortalConfig({ ...portalConfig, welcomeMessage: e.target.value })} placeholder="Welcome message" className="min-h-24 rounded-xl border border-zinc-200 px-4 py-3 text-sm md:col-span-2" />
          </div>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
          <h2 className="font-bold text-zinc-900">Quick Actions</h2>
          <div className="mt-4 grid gap-2">
            {['Create Customer Login', 'Send Invitation', 'Preview Portal', 'Manage Branding'].map((action) => (
              <button key={action} className="flex items-center gap-2 rounded-xl border border-zinc-100 bg-zinc-50 px-3 py-2 text-left text-sm font-semibold text-zinc-700 hover:bg-primary/5"><Send className="h-4 w-4 text-primary" /> {action}</button>
            ))}
          </div>
          <div className="mt-5 rounded-xl bg-zinc-50 p-3 text-xs text-zinc-500">Portal roles: {portalConfig.portalRoles.join(', ')}</div>
        </section>
      </div>

      <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h2 className="font-bold text-zinc-900">Portal Navigation Configuration</h2>
        <p className="mt-1 text-sm text-zinc-500">Enable modules globally today; the same framework is ready for role/account overrides.</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {PORTAL_MODULES.map((module) => (
            <label key={module} className="flex items-center gap-2 rounded-xl border border-zinc-100 bg-zinc-50 px-3 py-2 text-sm font-semibold text-zinc-700">
              <input type="checkbox" checked={portalConfig.enabledModules.includes(module)} onChange={() => toggleModule(module)} />
              {module}
            </label>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h2 className="font-bold text-zinc-900">Escalation Contacts</h2>
        <p className="mt-1 text-sm text-zinc-500">These contacts are shown in the customer portal Escalation page.</p>
        <div className="mt-4 space-y-3">
          {(portalConfig.escalationContacts || []).map((contact: any, index: number) => (
            <div key={index} className="grid gap-2 md:grid-cols-4">
              <input value={contact.role || ''} onChange={(e) => {
                const next = [...(portalConfig.escalationContacts || [])];
                next[index] = { ...next[index], role: e.target.value };
                setPortalConfig({ ...portalConfig, escalationContacts: next });
              }} placeholder="Role" className="rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <input value={contact.name || ''} onChange={(e) => {
                const next = [...(portalConfig.escalationContacts || [])];
                next[index] = { ...next[index], name: e.target.value };
                setPortalConfig({ ...portalConfig, escalationContacts: next });
              }} placeholder="Name" className="rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <input value={contact.email || ''} onChange={(e) => {
                const next = [...(portalConfig.escalationContacts || [])];
                next[index] = { ...next[index], email: e.target.value };
                setPortalConfig({ ...portalConfig, escalationContacts: next });
              }} placeholder="Email" className="rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <input value={contact.phone || ''} onChange={(e) => {
                const next = [...(portalConfig.escalationContacts || [])];
                next[index] = { ...next[index], phone: e.target.value };
                setPortalConfig({ ...portalConfig, escalationContacts: next });
              }} placeholder="Phone" className="rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm space-y-3">
          <h2 className="flex items-center gap-2 font-bold text-zinc-900"><Plus className="h-5 w-5 text-primary" /> Create Customer Login</h2>
          <select value={userForm.accountId} onChange={(e) => setUserForm({ ...userForm, accountId: e.target.value })} className="w-full rounded-xl border border-zinc-200 px-4 py-2">
            <option value="">Select account</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })} className="w-full rounded-xl border border-zinc-200 px-4 py-2">
            {portalConfig.portalRoles.map((role) => <option key={role}>{role}</option>)}
          </select>
          <input value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} placeholder="Customer name" className="w-full rounded-xl border border-zinc-200 px-4 py-2" />
          <input value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} placeholder="Customer email" className="w-full rounded-xl border border-zinc-200 px-4 py-2" />
          <input type="password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder="Temporary password" className="w-full rounded-xl border border-zinc-200 px-4 py-2" />
          <button onClick={createUser} className="rounded-xl bg-primary px-4 py-2 font-bold text-white">Create Login</button>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm space-y-3">
          <h2 className="font-bold text-zinc-900">Resource Center</h2>
          <select value={linkForm.category} onChange={(e) => setLinkForm({ ...linkForm, category: e.target.value })} className="w-full rounded-xl border border-zinc-200 px-4 py-2">
            {RESOURCE_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
          </select>
          <input value={linkForm.label} onChange={(e) => setLinkForm({ ...linkForm, label: e.target.value })} placeholder="Resource title" className="w-full rounded-xl border border-zinc-200 px-4 py-2" />
          <input value={linkForm.description} onChange={(e) => setLinkForm({ ...linkForm, description: e.target.value })} placeholder="Description" className="w-full rounded-xl border border-zinc-200 px-4 py-2" />
          <input value={linkForm.url} onChange={(e) => setLinkForm({ ...linkForm, url: e.target.value })} placeholder="https://..." className="w-full rounded-xl border border-zinc-200 px-4 py-2" />
          <button onClick={createLink} className="rounded-xl bg-primary px-4 py-2 font-bold text-white">Add Resource</button>
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
          <h2 className="font-bold text-zinc-900">Portal Users</h2>
          <div className="mt-3 space-y-2">
            {portalUsers.map((u) => <div key={u.id} className="rounded-xl bg-zinc-50 px-3 py-2 text-sm text-zinc-700">{u.name} ({u.email}) • {u.accountName}</div>)}
          </div>
        </section>
        <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
          <h2 className="font-bold text-zinc-900">Resources</h2>
          <div className="mt-3 space-y-2">
            {links.map((l) => <div key={l.id} className="rounded-xl bg-zinc-50 px-3 py-2 text-sm text-zinc-700">{l.label} — {l.url}</div>)}
          </div>
        </section>
      </div>
    </div>
  );
}
