import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import BrandLogo, { BRAND_NAME } from '../components/BrandLogo';

export default function CustomerPortal() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [data, setData] = useState<any>(null);
  const [ticket, setTicket] = useState({ title: '', description: '', ticketType: 'issue', priority: 'Medium', attachmentUrl: '', attachmentMeta: null as any });
  const [ticketSearch, setTicketSearch] = useState('');
  const [kbSearch, setKbSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [error, setError] = useState('');
  const [selectedTicket, setSelectedTicket] = useState<any>(null);
  const [comments, setComments] = useState<any[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [commentAttachment, setCommentAttachment] = useState('');
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [ticketFeedback, setTicketFeedback] = useState({ comments: '', overallExperience: 5, communication: 5, resolutionTime: 5, productSatisfaction: 5, csat: 5, nps: 8 });
  const [generalFeedback, setGeneralFeedback] = useState({ category: 'General', rating: 5, comments: '' });
  const [activePage, setActivePage] = useState('Dashboard');

  const load = async () => {
    const res = await fetch('/api/portal/me');
    if (res.ok) {
      const d = await res.json();
      setData(d);
      setLoggedIn(true);
      setError('');
    } else {
      setLoggedIn(false);
      setData(null);
      setError('Failed to load portal data');
    }
  };

  const login = async () => {
    const res = await fetch('/api/portal/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (res.ok) load();
    else setError('Invalid credentials');
  };

  const logout = async () => {
    await fetch('/api/portal/logout', { method: 'POST' });
    setLoggedIn(false);
    setData(null);
    setEmail('');
    setPassword('');
    setShowUserMenu(false);
    setError('');
  };

  const updatePassword = async () => {
    if (!passwordForm.currentPassword || !passwordForm.newPassword) return setError('Please fill all password fields');
    if (passwordForm.newPassword !== passwordForm.confirmPassword) return setError('New password and confirm password must match');
    setPasswordSaving(true);
    const res = await fetch('/api/portal/update-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: passwordForm.currentPassword, newPassword: passwordForm.newPassword }),
    });
    const d = await res.json().catch(() => ({}));
    setPasswordSaving(false);
    if (!res.ok) return setError(d?.error || 'Failed to update password');
    setShowPasswordModal(false);
    setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setError('Password updated successfully');
  };

  const createTicket = async () => {
    const res = await fetch('/api/portal/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ticket),
    });
    if (!res.ok) return setError('Failed to create ticket');
    setTicket({ title: '', description: '', ticketType: 'issue', priority: 'Medium', attachmentUrl: '', attachmentMeta: null });
    load();
  };

  const openTicketModal = async (ticketId: string) => {
    const [ticketRes, commentsRes] = await Promise.all([
      fetch(`/api/portal/tickets/${ticketId}`),
      fetch(`/api/portal/tickets/${ticketId}/comments`),
    ]);
    const ticketData = await ticketRes.json().catch(() => ({}));
    const commentsData = await commentsRes.json().catch(() => []);
    if (!ticketRes.ok) return setError(ticketData?.error || 'Failed to open ticket');
    setSelectedTicket(ticketData);
    setComments(Array.isArray(commentsData) ? commentsData : []);
  };

  const saveTicket = async () => {
    if (!selectedTicket) return;
    const res = await fetch(`/api/portal/tickets/${selectedTicket.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: selectedTicket.title, description: selectedTicket.description, attachmentUrl: selectedTicket.attachmentUrl || '' }),
    });
    if (!res.ok) return setError('Failed to save ticket');
    await openTicketModal(selectedTicket.id);
    load();
  };

  const addComment = async () => {
    if (!selectedTicket || !commentBody.trim()) return;
    const res = await fetch(`/api/portal/tickets/${selectedTicket.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: commentBody.trim(), attachmentUrl: commentAttachment || '' }),
    });
    if (!res.ok) return setError('Failed to add comment');
    setCommentBody('');
    setCommentAttachment('');
    await openTicketModal(selectedTicket.id);
  };
  const submitTicketFeedback = async () => {
    if (!selectedTicket) return;
    const res = await fetch('/api/portal/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticketId: selectedTicket.id, ...ticketFeedback, feedback: ticketFeedback.comments }),
    });
    if (!res.ok) return setError('Failed to submit feedback');
    setTicketFeedback({ comments: '', overallExperience: 5, communication: 5, resolutionTime: 5, productSatisfaction: 5, csat: 5, nps: 8 });
  };
  const submitQuarterlyFeedback = async () => {
    const res = await fetch('/api/portal/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...ticketFeedback, feedback: ticketFeedback.comments, source: 'portal_quarterly' }),
    });
    if (!res.ok) return setError('Failed to submit quarterly feedback');
    setTicketFeedback({ comments: '', overallExperience: 5, communication: 5, resolutionTime: 5, productSatisfaction: 5, csat: 5, nps: 8 });
    load();
  };


  const handleTicketFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 750_000) return setError('File size too large. Please upload a smaller file or paste an attachment URL.');
    const reader = new FileReader();
    reader.onerror = () => setError('Upload failed. Please retry.');
    reader.onload = () => setTicket((current) => ({ ...current, attachmentUrl: String(reader.result || ''), attachmentMeta: { name: file.name, type: file.type, size: file.size } }));
    reader.readAsDataURL(file);
  };

  const exportTickets = () => {
    const rows = (data?.tickets || []).map((t: any) => ({
      TicketID: t.id,
      Status: t.status,
      Priority: t.priority,
      CreatedDate: t.createdAt ? new Date(t.createdAt).toISOString() : '',
      LastUpdated: t.updatedAt ? new Date(t.updatedAt).toISOString() : '',
      AssignedAgent: t.assignedTo || '',
    }));
    const escapeCsv = (value: any) => /[",\n\r]/.test(String(value ?? '')) ? `"${String(value ?? '').replace(/"/g, '""')}"` : String(value ?? '');
    const headers = ['TicketID', 'Status', 'Priority', 'CreatedDate', 'LastUpdated', 'AssignedAgent'];
    const csv = [headers.join(','), ...rows.map((row: any) => headers.map((header) => escapeCsv(row[header])).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `portal-tickets-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const submitGeneralFeedback = async () => {
    const res = await fetch('/api/portal/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'portal_general', category: generalFeedback.category, comments: generalFeedback.comments, overallExperience: generalFeedback.rating, communication: generalFeedback.rating, resolutionTime: generalFeedback.rating, productSatisfaction: generalFeedback.rating, csat: generalFeedback.rating }),
    });
    if (!res.ok) return setError('Failed to submit feedback');
    setGeneralFeedback({ category: 'General', rating: 5, comments: '' });
    load();
  };

  useEffect(() => {
    if (!loggedIn) return;
    load();
    const i = setInterval(load, 10000);
    return () => clearInterval(i);
  }, [loggedIn]);

  if (!loggedIn) {
    return (
      <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl border border-zinc-200 shadow-sm w-full max-w-md space-y-3">
          <div className="flex justify-center pb-2">
            <BrandLogo className="h-12 w-auto object-contain" showPowered />
          </div>
          <h1 className="text-2xl font-bold">Customer Portal</h1>
          {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded p-2">{error}</div>}
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
          <button onClick={login} className="w-full px-4 py-2 bg-primary text-white rounded-lg">Login</button>
        </div>
      </div>
    );
  }

  const allTickets = data?.tickets || [];
  const filteredTickets = allTickets.filter((t: any) => {
    const search = ticketSearch.trim().toLowerCase();
    const matchesSearch = !search || String(t.title || '').toLowerCase().includes(search) || String(t.description || '').toLowerCase().includes(search);
    const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
    const matchesType = typeFilter === 'all' || t.ticketType === typeFilter;
    return matchesSearch && matchesStatus && matchesType;
  });

  const statusOptions = Array.from(new Set(allTickets.map((t: any) => t.status).filter(Boolean)));
  const openTickets = allTickets.filter((t: any) => !['resolved', 'closed', 'completed'].includes(String(t.status || '').toLowerCase()));
  const portalMenu = ['Dashboard', 'Account Overview', 'Contacts', 'QBRs', 'Tickets', 'Knowledge Base', 'Feedback', 'Escalation', 'Reports', 'Resources'];

  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="sticky top-0 z-20 bg-white border-b border-zinc-200">
        <div className="max-w-5xl mx-auto px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2"><BrandLogo className="h-9 w-auto object-contain" showPowered /><span className="font-semibold text-zinc-700">{BRAND_NAME} Portal</span></div>
          <div className="relative">
            <button onClick={() => setShowUserMenu((v) => !v)} className="px-3 py-2 text-sm border border-zinc-200 rounded-lg bg-white hover:bg-zinc-50">{data?.user?.name}</button>
            {showUserMenu && (
              <div className="absolute right-0 mt-2 w-44 rounded-lg border border-zinc-200 bg-white shadow-lg overflow-hidden">
                <button onClick={() => { setShowUserMenu(false); setShowPasswordModal(true); }} className="w-full text-left px-3 py-2 text-sm hover:bg-zinc-50">Update Password</button>
                <button onClick={logout} className="w-full text-left px-3 py-2 text-sm text-rose-600 hover:bg-rose-50">Logout</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-5xl mx-auto p-6 space-y-6">
        {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded p-2">{error}</div>}
        <nav className="flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-white p-3">
          {portalMenu.map((item) => <button key={item} onClick={() => setActivePage(item)} className={`rounded-xl px-3 py-2 text-sm ${activePage === item ? 'bg-primary text-white' : 'bg-zinc-50 text-zinc-700 hover:bg-zinc-100'}`}>{item}</button>)}
        </nav>
        <h1 className="text-3xl font-bold text-zinc-900">Welcome, {data?.user?.name}</h1>
        <div className="grid gap-3 md:grid-cols-4">
          <div className="rounded-2xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Open Tickets</p><p className="text-2xl font-bold">{openTickets.length}</p></div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Pending Tasks</p><p className="text-2xl font-bold">{data?.pendingTasks?.length || 0}</p></div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Upcoming Renewal</p><p className="text-sm font-bold">{data?.account?.renewalDate ? new Date(data.account.renewalDate).toLocaleDateString() : '—'}</p></div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Last Feedback</p><p className="text-sm font-bold">{data?.lastFeedback?.createdAt ? new Date(data.lastFeedback.createdAt).toLocaleDateString() : 'Not submitted'}</p></div>
        </div>
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <h2 className="font-bold mb-2">Recent Actions Taken by CS Team</h2>
          <div className="space-y-2">
            {(data?.recentActions || []).map((action: any) => <div key={action.id} className="rounded-lg bg-zinc-50 p-2 text-sm"><span className="font-medium">{action.type}</span> — {action.summary}</div>)}
            {(data?.recentActions || []).length === 0 && <p className="text-sm text-zinc-500">No recent actions yet.</p>}
          </div>
        </div>
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <h2 className="font-bold mb-2">Account Snapshot</h2>
          <p className="text-sm text-zinc-700">Name: {data?.account?.name}</p>
          <p className="text-sm text-zinc-700">Renewal: {data?.account?.renewalDate ? new Date(data.account.renewalDate).toLocaleDateString() : '—'}</p>
          <p className="text-sm text-zinc-700">Status: {data?.account?.status}</p>
        </div>
        {data?.quarterlyFeedbackDue && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-2">
            <h2 className="font-bold">Quarterly Feedback (Required This Quarter)</h2>
            <textarea value={ticketFeedback.comments} onChange={(e) => setTicketFeedback({ ...ticketFeedback, comments: e.target.value })} placeholder="Share this quarter’s feedback" className="w-full px-3 py-2 border border-zinc-200 rounded-lg bg-white" />
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min={1} max={5} value={ticketFeedback.csat} onChange={(e) => setTicketFeedback({ ...ticketFeedback, csat: Number(e.target.value) })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg bg-white" />
              <input type="number" min={0} max={10} value={ticketFeedback.nps} onChange={(e) => setTicketFeedback({ ...ticketFeedback, nps: Number(e.target.value) })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg bg-white" />
            </div>
            <button onClick={submitQuarterlyFeedback} className="px-4 py-2 bg-primary text-white rounded-lg">Submit Quarterly Feedback</button>
          </div>
        )}
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <h2 className="font-bold mb-2">Help & FAQ</h2>
          <div className="space-y-2">
            {(data?.faqs || []).map((f: any) => <details key={f.id} className="border border-zinc-200 rounded p-2"><summary className="font-medium cursor-pointer">{f.question}</summary><p className="text-sm text-zinc-600 mt-2">{f.answer}</p></details>)}
            {(data?.faqs || []).length === 0 && <p className="text-sm text-zinc-500">No FAQs available.</p>}
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
          <h2 className="font-bold">Create Ticket</h2>
          <input value={ticket.title} onChange={(e) => setTicket({ ...ticket, title: e.target.value })} placeholder="Title" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
          <textarea value={ticket.description} onChange={(e) => setTicket({ ...ticket, description: e.target.value })} placeholder="Describe your request" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
          <input value={ticket.attachmentUrl} onChange={(e) => setTicket({ ...ticket, attachmentUrl: e.target.value })} placeholder="Attachment URL (optional)" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
          <label className="block rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-3 text-sm text-zinc-600">
            Upload File (optional)
            <input type="file" onChange={handleTicketFile} className="mt-2 block w-full text-xs" />
            {ticket.attachmentMeta && <span className="mt-1 block text-xs text-emerald-700">Attached: {ticket.attachmentMeta.name}</span>}
          </label>
          <div className="grid grid-cols-2 gap-3">
            <select value={ticket.ticketType} onChange={(e) => setTicket({ ...ticket, ticketType: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg"><option value="issue">Issue</option><option value="task">Task</option><option value="feature_request">Feature Request</option></select>
            <select value={ticket.priority} onChange={(e) => setTicket({ ...ticket, priority: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg"><option>Low</option><option>Medium</option><option>High</option></select>
          </div>
          <button onClick={createTicket} className="px-4 py-2 bg-primary text-white rounded-lg">Submit Ticket</button>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-bold">Ticket Status</h2>
            <button onClick={exportTickets} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50">Export Tickets</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
            <input value={ticketSearch} onChange={(e) => setTicketSearch(e.target.value)} placeholder="Search tickets" className="px-4 py-2 border border-zinc-200 rounded-lg" />
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-4 py-2 border border-zinc-200 rounded-lg"><option value="all">All statuses</option>{statusOptions.map((status: string) => (<option key={status} value={status}>{status}</option>))}</select>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-4 py-2 border border-zinc-200 rounded-lg"><option value="all">All types</option><option value="issue">Issue</option><option value="task">Task</option><option value="feature_request">Feature Request</option></select>
          </div>
          <div className="space-y-2">
            {filteredTickets.map((t: any) => (<div key={t.id} className="text-sm text-zinc-700 flex items-center justify-between gap-3"><span>{t.title} • {t.ticketType} • {t.priority} • {t.status}</span><button onClick={() => openTicketModal(t.id)} className="px-2 py-1 text-xs border border-primary/30 text-primary rounded hover:bg-primary/5">View</button></div>))}
            {filteredTickets.length === 0 && (<p className="text-sm text-zinc-500">No tickets match your filters.</p>)}
          </div>
        </div>
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <h2 className="font-bold mb-2">Knowledge Base</h2>
          <input value={kbSearch} placeholder="Search articles" className="mb-3 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm" onChange={(e) => setKbSearch(e.target.value)} />
          <div className="space-y-2">
            {(data?.knowledgeBase || []).filter((article: any) => !kbSearch || `${article.title} ${article.category} ${article.tags?.join(' ')}`.toLowerCase().includes(kbSearch.toLowerCase())).map((article: any) => (
              <details key={article.id} className="rounded-lg border border-zinc-200 p-3">
                <summary className="cursor-pointer font-medium">{article.title} <span className="text-xs text-zinc-400">({article.category})</span></summary>
                <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-600">{article.content}</p>
              </details>
            ))}
            {(data?.knowledgeBase || []).length === 0 && <p className="text-sm text-zinc-500">No customer-facing articles are available.</p>}
          </div>
        </div>
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
          <h2 className="font-bold">Feedback</h2>
          <select value={generalFeedback.category} onChange={(e) => setGeneralFeedback({ ...generalFeedback, category: e.target.value })} className="w-full rounded-lg border border-zinc-200 px-3 py-2"><option>General</option><option>Product</option><option>Support</option><option>Renewal</option></select>
          <input type="number" min={1} max={5} value={generalFeedback.rating} onChange={(e) => setGeneralFeedback({ ...generalFeedback, rating: Number(e.target.value) })} className="w-full rounded-lg border border-zinc-200 px-3 py-2" />
          <textarea value={generalFeedback.comments} onChange={(e) => setGeneralFeedback({ ...generalFeedback, comments: e.target.value })} placeholder="Comments" className="w-full rounded-lg border border-zinc-200 px-3 py-2" />
          <p className="text-xs text-zinc-500">Your feedback updates account health signals and notifies your Customer Success team.</p>
          <button onClick={submitGeneralFeedback} className="rounded-lg bg-primary px-4 py-2 text-white">Submit Feedback</button>
        </div>
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <h2 className="font-bold mb-2">Escalation</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {(data?.escalationContacts || []).map((contact: any, idx: number) => (
              <div key={idx} className="rounded-xl border border-zinc-200 p-3 text-sm">
                <p className="font-bold">{contact.role}</p>
                <p>{contact.name || 'Contact not configured'}</p>
                {contact.email && <a className="text-primary underline" href={`mailto:${contact.email}`}>{contact.email}</a>}
                {contact.phone && <p>{contact.phone}</p>}
              </div>
            ))}
            {(data?.escalationContacts || []).length === 0 && <p className="text-sm text-zinc-500">Escalation contacts are not configured yet.</p>}
          </div>
        </div>
      </div>

      {showPasswordModal && (
        <div className="fixed inset-0 z-40 bg-black/30 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-zinc-200 rounded-2xl shadow-2xl p-5 space-y-3">
            <h3 className="text-lg font-semibold">Update Password</h3>
            <input type="password" value={passwordForm.currentPassword} onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })} placeholder="Current Password" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
            <input type="password" value={passwordForm.newPassword} onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })} placeholder="New Password" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
            <input type="password" value={passwordForm.confirmPassword} onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })} placeholder="Confirm Password" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setShowPasswordModal(false)} className="px-3 py-2 text-sm border border-zinc-200 rounded-lg">Cancel</button>
              <button disabled={passwordSaving} onClick={updatePassword} className="px-3 py-2 text-sm bg-primary text-white rounded-lg disabled:opacity-50">{passwordSaving ? 'Saving...' : 'Update'}</button>
            </div>
          </div>
        </div>
      )}

      {selectedTicket && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl bg-white rounded-2xl border border-zinc-200 shadow-2xl p-5 grid md:grid-cols-[2fr_1fr] gap-4">
            <div className="space-y-3">
              <div className="flex justify-between items-center"><h3 className="text-lg font-bold text-brand-ink">Ticket</h3><button onClick={() => setSelectedTicket(null)}>✕</button></div>
              <input value={selectedTicket.title} onChange={(e) => setSelectedTicket({ ...selectedTicket, title: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
              <textarea value={selectedTicket.description || ''} onChange={(e) => setSelectedTicket({ ...selectedTicket, description: e.target.value })} className="w-full min-h-28 px-3 py-2 border border-zinc-200 rounded-lg" />
              <input value={selectedTicket.attachmentUrl || ''} onChange={(e) => setSelectedTicket({ ...selectedTicket, attachmentUrl: e.target.value })} placeholder="Attachment URL" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
              <button onClick={saveTicket} className="px-4 py-2 bg-primary text-white rounded-lg">Save</button>
              <div className="space-y-2">
                {comments.map((c) => (<div key={c.id} className="p-2 bg-zinc-50 border border-zinc-200 rounded-lg"><div className="text-xs text-zinc-500">{c.authorName} · {c.authorRole} · {new Date(c.createdAt).toLocaleString()}</div><p className="text-sm mt-1">{c.body}</p>{c.attachmentUrl && <a href={c.attachmentUrl} target="_blank" rel="noreferrer" className="text-xs text-primary underline">Attachment</a>}</div>))}
                <textarea value={commentBody} onChange={(e) => setCommentBody(e.target.value)} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" placeholder="Add comment" />
                <input value={commentAttachment} onChange={(e) => setCommentAttachment(e.target.value)} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" placeholder="Attachment URL (optional)" />
                <button onClick={addComment} className="px-3 py-2 bg-primary text-white rounded-lg text-sm">Add Comment</button>
              </div>
            </div>
            <div className="bg-zinc-50 rounded-xl border border-zinc-200 p-3 text-sm space-y-2">
              <p><span className="font-semibold">Status:</span> {selectedTicket.status}</p>
              <p><span className="font-semibold">Work Type:</span> {selectedTicket.ticketType}</p>
              <p><span className="font-semibold">Priority:</span> {selectedTicket.priority}</p>
              <p><span className="font-semibold">Created:</span> {new Date(selectedTicket.createdAt).toLocaleString()}</p>
              <p><span className="font-semibold">Updated:</span> {new Date(selectedTicket.updatedAt).toLocaleString()}</p>
              <hr className="my-2" />
              <p className="font-semibold">Ticket Feedback</p>
              <p className="text-xs text-zinc-500">Feedback updates your account health signals and notifies your Customer Success team.</p>
              {[
                ['overallExperience', 'Overall Experience', 'Rate your overall satisfaction with the support experience'],
                ['communication', 'Communication', 'How clearly and effectively did our team communicate?'],
                ['resolutionTime', 'Resolution Time', 'How satisfied are you with the time taken to resolve your issue?'],
                ['productSatisfaction', 'Product Satisfaction', 'How satisfied are you with the product outcome?'],
              ].map(([key, label, help]) => (
                <label key={key} className="block">
                  <span className="text-xs font-semibold text-zinc-700">{label}</span>
                  <span className="block text-[11px] text-zinc-500">{help}</span>
                  <select value={(ticketFeedback as any)[key]} onChange={(e) => setTicketFeedback({ ...ticketFeedback, [key]: Number(e.target.value), csat: Number(e.target.value) })} className="mt-1 w-full rounded border border-zinc-200 px-2 py-1">
                    {[1, 2, 3, 4, 5].map((score) => <option key={score} value={score}>{'⭐'.repeat(score)} ({score}/5)</option>)}
                  </select>
                </label>
              ))}
              <textarea value={ticketFeedback.comments} onChange={(e) => setTicketFeedback({ ...ticketFeedback, comments: e.target.value })} placeholder="Comments" className="w-full px-2 py-1 border border-zinc-200 rounded" />
              <button onClick={submitTicketFeedback} className="w-full px-2 py-1.5 bg-primary text-white rounded">Submit Feedback</button>
            </div>
          </div>
        </div>
      )}
      <footer className="py-6 text-center text-xs text-zinc-400">Powered by CSBuddyPro</footer>
    </div>
  );
}
