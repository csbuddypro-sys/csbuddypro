import { useState } from 'react';

export default function CustomerPortal() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [data, setData] = useState<any>(null);
  const [ticket, setTicket] = useState({ title: '', description: '', ticketType: 'issue', priority: 'Medium' });

  const load = async () => {
    const res = await fetch('/api/portal/me');
    if (res.ok) {
      const d = await res.json();
      setData(d);
      setLoggedIn(true);
    }
  };

  const login = async () => {
    const res = await fetch('/api/portal/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (res.ok) load();
    else alert('Invalid credentials');
  };

  const createTicket = async () => {
    await fetch('/api/portal/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ticket),
    });
    setTicket({ title: '', description: '', ticketType: 'issue', priority: 'Medium' });
    load();
  };

  if (!loggedIn) {
    return (
      <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl border border-zinc-200 shadow-sm w-full max-w-md space-y-3">
          <h1 className="text-2xl font-bold">Customer Portal</h1>
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
          <button onClick={login} className="w-full px-4 py-2 bg-primary text-white rounded-lg">Login</button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <h1 className="text-3xl font-bold text-zinc-900">Welcome, {data?.user?.name}</h1>
      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <h2 className="font-bold mb-2">Account Snapshot</h2>
        <p className="text-sm text-zinc-700">Name: {data?.account?.name}</p>
        <p className="text-sm text-zinc-700">Renewal: {data?.account?.renewalDate ? new Date(data.account.renewalDate).toLocaleDateString() : '—'}</p>
        <p className="text-sm text-zinc-700">Status: {data?.account?.status}</p>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
        <h2 className="font-bold">Create Ticket</h2>
        <input value={ticket.title} onChange={(e) => setTicket({ ...ticket, title: e.target.value })} placeholder="Title" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <textarea value={ticket.description} onChange={(e) => setTicket({ ...ticket, description: e.target.value })} placeholder="Describe your request" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <div className="grid grid-cols-2 gap-3">
          <select value={ticket.ticketType} onChange={(e) => setTicket({ ...ticket, ticketType: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg">
            <option value="issue">Issue</option>
            <option value="task">Task</option>
            <option value="feature_request">Feature Request</option>
          </select>
          <select value={ticket.priority} onChange={(e) => setTicket({ ...ticket, priority: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg">
            <option>Low</option><option>Medium</option><option>High</option>
          </select>
        </div>
        <button onClick={createTicket} className="px-4 py-2 bg-primary text-white rounded-lg">Submit Ticket</button>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <h2 className="font-bold mb-2">Ticket Status</h2>
        <div className="space-y-2">
          {(data?.tickets || []).map((t: any) => (
            <div key={t.id} className="text-sm text-zinc-700">{t.title} • {t.ticketType} • {t.priority} • {t.status}</div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <h2 className="font-bold mb-2">Quick Links</h2>
        <div className="space-y-2">
          {(data?.quickLinks || []).map((l: any) => (
            <a key={l.id} href={l.url} target="_blank" rel="noreferrer" className="block text-primary text-sm underline">{l.label}</a>
          ))}
        </div>
      </div>
    </div>
  );
}
