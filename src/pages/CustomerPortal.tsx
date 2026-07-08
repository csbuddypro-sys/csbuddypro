import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [qbrSearch, setQbrSearch] = useState('');
  const [qbrFilter, setQbrFilter] = useState('all');
  const [selectedQbr, setSelectedQbr] = useState<any>(null);
  const navigate = useNavigate();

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


  const readTicketFile = (event: ChangeEvent<HTMLInputElement>, onLoad: (url: string, file: File) => void) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      event.target.value = '';
      return setError('File size too large. Please use the Attachment URL field for files above 5MB.');
    }
    const reader = new FileReader();
    reader.onerror = () => setError('Upload failed. Please retry or use the Attachment URL field.');
    reader.onload = () => {
      onLoad(String(reader.result || ''), file);
      setError('');
    };
    reader.readAsDataURL(file);
  };

  const handleTicketFile = (event: ChangeEvent<HTMLInputElement>) => {
    readTicketFile(event, (url, file) => setTicket((current) => ({ ...current, attachmentUrl: url, attachmentMeta: { name: file.name, type: file.type, size: file.size } })));
  };

  const handleSelectedTicketFile = (event: ChangeEvent<HTMLInputElement>) => {
    readTicketFile(event, (url) => setSelectedTicket((current: any) => current ? { ...current, attachmentUrl: url } : current));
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
  const configuredModules = data?.portalConfig?.enabledModules || [];
  const basePortalMenu = ['Dashboard', 'Account Overview', 'Tickets', 'QBRs', 'Knowledge Base'];
  const portalMenu = basePortalMenu.filter((item) => configuredModules.length === 0 || configuredModules.includes(item));
  const filteredQbrs = (data?.qbrs || []).filter((item: any) => {
    const text = `${item.title || ''} ${item.objective || ''} ${item.status || ''}`.toLowerCase();
    const matchesSearch = !qbrSearch.trim() || text.includes(qbrSearch.trim().toLowerCase());
    const status = String(item.status || '').toLowerCase();
    const matchesFilter = qbrFilter === 'all' || (qbrFilter === 'completed' ? status.includes('complete') : !status.includes('complete'));
    return matchesSearch && matchesFilter;
  });
  const nextActions = [
    (data?.qbrs || []).some((q: any) => !String(q.status || '').toLowerCase().includes('complete')) ? 'QBR due or upcoming' : '',
    data?.account?.renewalDate ? `Renewal upcoming on ${new Date(data.account.renewalDate).toLocaleDateString()}` : '',
    (data?.pendingTasks || []).length ? `${data.pendingTasks.length} pending task(s)` : '',
  ].filter(Boolean);

  return (
    <>
      <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/95 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2"><button onClick={() => setMobileNavOpen((v) => !v)} className="rounded-lg border border-zinc-200 px-2 py-1 text-sm md:hidden">☰</button><BrandLogo className="h-9 w-auto object-contain" showPowered /><span className="font-semibold text-zinc-700">{BRAND_NAME} Portal</span></div>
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

      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded p-2">{error}</div>}
        <nav className={`${mobileNavOpen ? 'flex' : 'hidden'} md:flex flex-col md:flex-row gap-2 rounded-xl border border-zinc-200 bg-white p-2 sticky top-[58px] z-10`}>
          {portalMenu.map((item) => <button key={item} onClick={() => { setActivePage(item); setMobileNavOpen(false); }} className={`rounded-lg px-3 py-2 text-left text-sm ${activePage === item ? 'bg-zinc-900 text-white' : 'text-zinc-700 hover:bg-zinc-100'}`}>{item}</button>)}
        </nav>
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Welcome, {data?.user?.name}</h1>
          <p className="mt-1 text-zinc-500">A simple workspace for your account, tickets, QBRs, and help articles.</p>
        </div>

        {activePage === 'Dashboard' && (
          <div className="space-y-6">
            <div className="grid gap-3 md:grid-cols-4">
              <div className="rounded-xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Open Tickets</p><p className="text-2xl font-semibold">{openTickets.length}</p></div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Pending Tasks</p><p className="text-2xl font-semibold">{data?.pendingTasks?.length || 0}</p></div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Renewal Date</p><p className="text-sm font-semibold">{data?.account?.renewalDate ? new Date(data.account.renewalDate).toLocaleDateString() : '—'}</p></div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Health Score</p><p className="text-2xl font-semibold">{data?.account?.health || '—'}</p></div>
            </div>
            <section className="rounded-xl border border-zinc-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-zinc-900">Next Actions</h2>
              <div className="mt-3 space-y-2">
                {nextActions.map((action) => <div key={action} className="rounded-lg border border-zinc-100 px-3 py-2 text-sm text-zinc-700">{action}</div>)}
                {nextActions.length === 0 && <p className="text-sm text-zinc-500">You are all caught up.</p>}
              </div>
            </section>
            <section className="rounded-xl border border-zinc-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-zinc-900">Activity Feed</h2>
              <div className="mt-3 space-y-2">
                {(data?.recentActions || []).map((action: any) => <div key={action.id} className="rounded-lg border border-zinc-100 px-3 py-2 text-sm"><span className="font-medium">{action.type}</span> — {action.summary}</div>)}
                {(data?.recentActions || []).length === 0 && <p className="text-sm text-zinc-500">No recent updates yet.</p>}
              </div>
            </section>
          </div>
        )}

        {activePage === 'Account Overview' && (
          <div className="space-y-6">
            <section className="rounded-xl border border-zinc-200 bg-white p-5">
              <h2 className="text-xl font-semibold text-zinc-900">{data?.account?.name}</h2>
              <div className="mt-4 grid gap-3 md:grid-cols-4">
                <div><p className="text-xs uppercase tracking-wide text-zinc-500">Lifecycle Status</p><span className="mt-1 inline-flex rounded-full bg-zinc-100 px-2 py-1 text-xs font-semibold text-zinc-700">{data?.account?.status || '—'}</span></div>
                <div><p className="text-xs uppercase tracking-wide text-zinc-500">Health Score</p><p className="mt-1 text-lg font-semibold text-zinc-900">{data?.account?.health || '—'}</p></div>
                <div><p className="text-xs uppercase tracking-wide text-zinc-500">Renewal Date</p><p className="mt-1 text-lg font-semibold text-primary">{data?.account?.renewalDate ? new Date(data.account.renewalDate).toLocaleDateString() : '—'}</p></div>
                <div><p className="text-xs uppercase tracking-wide text-zinc-500">Tier</p><p className="mt-1 text-lg font-semibold text-zinc-900">{data?.account?.tier || '—'}</p></div>
              </div>
            </section>
            <section className="rounded-xl border border-zinc-200 bg-white p-5 space-y-3">
              <h2 className="text-lg font-semibold text-zinc-900">Feedback</h2>
              {(['overallExperience', 'communication', 'resolutionTime', 'productSatisfaction'] as const).map((key) => <label key={key} className="block text-sm"><span className="font-medium capitalize text-zinc-700">{key.replace(/([A-Z])/g, ' $1')}</span><select value={(ticketFeedback as any)[key]} onChange={(e) => setTicketFeedback({ ...ticketFeedback, [key]: Number(e.target.value), csat: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-zinc-200 px-3 py-2">{[1,2,3,4,5].map((score) => <option key={score} value={score}>{'⭐'.repeat(score)} ({score}/5)</option>)}</select></label>)}
              <textarea value={ticketFeedback.comments} onChange={(e) => setTicketFeedback({ ...ticketFeedback, comments: e.target.value })} placeholder="Comments" className="w-full rounded-lg border border-zinc-200 px-3 py-2" />
              <button onClick={submitQuarterlyFeedback} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">Submit Feedback</button>
            </section>
          </div>
        )}

        {activePage === 'QBRs' && (
          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div><h2 className="text-xl font-semibold text-zinc-900">QBRs</h2><p className="text-sm text-zinc-500">Review past and upcoming business reviews.</p></div>
              <div className="flex gap-2"><input value={qbrSearch} onChange={(e) => setQbrSearch(e.target.value)} placeholder="Search QBRs" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm" /><select value={qbrFilter} onChange={(e) => setQbrFilter(e.target.value)} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm"><option value="all">All</option><option value="completed">Completed</option><option value="upcoming">Upcoming</option></select></div>
            </div>
            <div className="mt-4 space-y-2">
              {filteredQbrs.map((item: any) => <button key={item.id} onClick={() => setSelectedQbr(item)} className="w-full rounded-lg border border-zinc-100 px-3 py-3 text-left hover:bg-zinc-50"><span className="block font-semibold text-zinc-900">{item.title || item.objective || 'Quarterly Business Review'}</span><span className="mt-1 block text-sm text-zinc-500">{item.scheduledDate ? new Date(item.scheduledDate).toLocaleDateString() : '—'} · {item.status || 'Upcoming'}</span></button>)}
              {filteredQbrs.length === 0 && <p className="text-sm text-zinc-500">No QBRs match your filters.</p>}
            </div>
          </div>
        )}

        {activePage === 'Tickets' && (
          <div className="space-y-6">
            <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
              <h2 className="font-bold">Create Ticket</h2>
              <input value={ticket.title} onChange={(e) => setTicket({ ...ticket, title: e.target.value })} placeholder="Title" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
              <textarea value={ticket.description} onChange={(e) => setTicket({ ...ticket, description: e.target.value })} placeholder="Describe your request" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
              <input value={ticket.attachmentUrl} onChange={(e) => setTicket({ ...ticket, attachmentUrl: e.target.value })} placeholder="Attachment URL (optional)" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
              <label className="block rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-3 text-sm text-zinc-600">
                Upload File (optional, max 5MB)
                <input type="file" onChange={handleTicketFile} className="mt-2 block w-full text-xs" />
                <span className="mt-1 block text-xs text-zinc-500">Files above 5MB should be shared with the Attachment URL field.</span>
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
                {filteredTickets.map((t: any) => (<div key={t.id} className="text-sm text-zinc-700 flex items-center justify-between gap-3 rounded-lg border border-zinc-100 p-2"><span>{t.title} • {t.ticketType} • {t.priority} • {t.status}</span><button onClick={() => openTicketModal(t.id)} className="text-primary text-xs underline">Open</button></div>))}
                {filteredTickets.length === 0 && <p className="text-sm text-zinc-500">No tickets match your filters.</p>}
              </div>
            </div>
          </div>
        )}

        {activePage === 'Knowledge Base' && (
          <div className="bg-white border border-zinc-200 rounded-2xl p-5">
            <h2 className="font-bold mb-2">Knowledge Base</h2>
            <input value={kbSearch} onChange={(e) => setKbSearch(e.target.value)} placeholder="Search articles" className="mb-3 w-full px-4 py-2 border border-zinc-200 rounded-lg" />
            <div className="space-y-2">
              {(data?.knowledgeBase || []).filter((article: any) => !kbSearch || `${article.title} ${article.category} ${article.content}`.toLowerCase().includes(kbSearch.toLowerCase())).map((article: any) => (
                <button key={article.id} onClick={() => navigate(`/knowledge-base/${article.id}`)} className="w-full rounded-xl border border-zinc-200 p-4 text-left hover:border-primary/30 hover:bg-primary/5">
                  <span className="block font-bold text-zinc-900">{article.title} <span className="text-xs font-medium text-zinc-500">({article.category})</span></span>
                  <span className="mt-1 block text-sm text-zinc-500">{article.summary || String(article.content || '').replace(/<[^>]*>/g, ' ').slice(0, 160)}</span>
                </button>
              ))}
              {(data?.knowledgeBase || []).length === 0 && <p className="text-sm text-zinc-500">No customer-facing articles are available.</p>}
            </div>
          </div>
        )}
        <footer className="py-6 text-center text-xs text-zinc-400">Powered by CSBuddyPro</footer>
      </div>
      </div>

      {selectedQbr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-3xl rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4"><div><h2 className="text-2xl font-bold text-zinc-900">{selectedQbr.title || selectedQbr.objective || 'Quarterly Business Review'}</h2><p className="mt-1 text-sm text-zinc-500">{selectedQbr.scheduledDate ? new Date(selectedQbr.scheduledDate).toLocaleDateString() : 'No date'} · {selectedQbr.status || 'Upcoming'}</p></div><button onClick={() => setSelectedQbr(null)} className="rounded-lg border border-zinc-200 px-3 py-1 text-sm">Close</button></div>
            <div className="mt-6 grid gap-4">
              <section className="rounded-xl border border-zinc-100 p-4"><h3 className="font-semibold text-zinc-900">Summary</h3><p className="mt-2 text-sm text-zinc-600">{selectedQbr.summary || selectedQbr.objective || 'No summary available.'}</p></section>
              <section className="rounded-xl border border-zinc-100 p-4"><h3 className="font-semibold text-zinc-900">Notes</h3><p className="mt-2 text-sm text-zinc-600 whitespace-pre-wrap">{selectedQbr.notes || 'No notes yet.'}</p></section>
              <section className="rounded-xl border border-zinc-100 p-4"><h3 className="font-semibold text-zinc-900">Action Items</h3><p className="mt-2 text-sm text-zinc-600 whitespace-pre-wrap">{selectedQbr.nextSteps || selectedQbr.actionItems || 'No action items recorded.'}</p></section>
              <section className="rounded-xl border border-zinc-100 p-4"><h3 className="font-semibold text-zinc-900">Timeline</h3><p className="mt-2 text-sm text-zinc-600">Created {selectedQbr.createdAt ? new Date(selectedQbr.createdAt).toLocaleDateString() : '—'} · Updated {selectedQbr.updatedAt ? new Date(selectedQbr.updatedAt).toLocaleDateString() : '—'}</p></section>
            </div>
          </div>
        </div>
      )}

        {activePage === 'Feedback' && (
          <div className="space-y-6">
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
            <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
              <h2 className="font-bold">General Feedback</h2>
              <select value={generalFeedback.category} onChange={(e) => setGeneralFeedback({ ...generalFeedback, category: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg"><option>General</option><option>Product</option><option>Support</option><option>Renewal</option></select>
              <input type="number" min={1} max={5} value={generalFeedback.rating} onChange={(e) => setGeneralFeedback({ ...generalFeedback, rating: Number(e.target.value) })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
              <textarea value={generalFeedback.comments} onChange={(e) => setGeneralFeedback({ ...generalFeedback, comments: e.target.value })} placeholder="Comments" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
              <button onClick={submitGeneralFeedback} className="px-4 py-2 bg-primary text-white rounded-lg">Submit Feedback</button>
            </div>
          </div>
        )}

        {activePage === 'Escalation' && (
          <div className="bg-white border border-zinc-200 rounded-2xl p-5">
            <h2 className="font-bold mb-2">Escalation Contacts</h2>
            <div className="space-y-2">
              {(data?.escalationContacts || []).map((contact: any, idx: number) => (<div key={idx} className="rounded-lg border border-zinc-200 p-3 text-sm"><p className="font-semibold">{contact.name}</p><p>{contact.role}</p><p>{contact.email}</p><p>{contact.phone}</p></div>))}
              {(data?.escalationContacts || []).length === 0 && <p className="text-sm text-zinc-500">No escalation contacts configured.</p>}
            </div>
          </div>
        )}

        {activePage === 'Reports' && (
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-2xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Current Health</p><p className="text-2xl font-bold">{data?.account?.health || '—'}</p></div>
            <div className="rounded-2xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Open Tickets</p><p className="text-2xl font-bold">{openTickets.length}</p></div>
            <div className="rounded-2xl border border-zinc-200 bg-white p-4"><p className="text-xs text-zinc-500">Renewal Date</p><p className="text-sm font-bold">{data?.account?.renewalDate ? new Date(data.account.renewalDate).toLocaleDateString() : '—'}</p></div>
          </div>
        )}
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
              <div className="space-y-2">
                <input value={selectedTicket.attachmentUrl || ''} onChange={(e) => setSelectedTicket({ ...selectedTicket, attachmentUrl: e.target.value })} placeholder="Attachment URL" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                <label className="block rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                  Upload File (optional, max 5MB)
                  <input type="file" onChange={handleSelectedTicketFile} className="mt-2 block w-full text-xs" />
                  <span className="mt-1 block text-zinc-500">Use Attachment URL for files above 5MB.</span>
                </label>
              </div>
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
    </>
  );
}
