import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import Papa from 'papaparse';

type Ticket = {
  id: string;
  accountId: string;
  accountName: string;
  title: string;
  description: string | null;
  ticketType: string;
  status: string;
  priority: string;
  assignedTo?: string | null;
  assignedToName?: string | null;
  tags?: string | null;
  attachmentUrl?: string | null;
  updatedAt: string;
  createdAt: string;
};

type Comment = {
  id: string;
  body: string;
  authorName: string;
  authorRole: string;
  attachmentUrl?: string | null;
  createdAt: string;
};

const STATUS_OPTIONS = ['To Do', 'In Progress', 'On Hold', 'Completed', 'Need More Information'];
const WORK_TYPES = ['issue', 'task', 'feature_request'];
const PRIORITIES = ['Low', 'Medium', 'High'];
const MAX_TICKET_UPLOAD_BYTES = 5 * 1024 * 1024;

export default function Tickets() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [portalUsers, setPortalUsers] = useState<Array<{ id: string; accountId: string; name: string; email?: string; source?: string }>>([]);
  const [assignees, setAssignees] = useState<Array<{ id: string; name: string; role: string }>>([]);
  const [filters, setFilters] = useState({ search: '', status: 'all', accountId: 'all', ticketType: 'all' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [commentAttachment, setCommentAttachment] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState({
    title: '', description: '', accountId: '', portalUserId: '', ticketType: 'issue', priority: 'Medium',
    attachmentUrl: '', assignedTo: '', tags: '',
  });

  const loadTickets = async () => {
    const q = new URLSearchParams();
    if (filters.search.trim()) q.set('search', filters.search.trim());
    if (filters.status !== 'all') q.set('status', filters.status);
    if (filters.accountId !== 'all') q.set('accountId', filters.accountId);
    if (filters.ticketType !== 'all') q.set('ticketType', filters.ticketType);
    const res = await fetch(`/api/support-tickets?${q.toString()}`);
    const data = await res.json().catch(() => []);
    if (!res.ok) return setError(data?.error || 'Failed to load tickets');
    setTickets(Array.isArray(data) ? data : []);
    setError('');
    setLoading(false);
  };

  const loadComments = async (ticketId: string) => {
    const res = await fetch(`/api/support-tickets/${ticketId}/comments`);
    const data = await res.json().catch(() => []);
    if (!res.ok) return setError(data?.error || 'Failed to load comments');
    setComments(Array.isArray(data) ? data : []);
  };

  useEffect(() => {
    const loadOptions = async () => {
      const res = await fetch('/api/support-ticket-options');
      const data = await res.json().catch(() => ({}));
      setAccounts(Array.isArray(data?.accounts) ? data.accounts : []);
      setPortalUsers(Array.isArray(data?.portalUsers) ? data.portalUsers : []);
      setAssignees(Array.isArray(data?.assignees) ? data.assignees : []);
    };
    loadOptions();
  }, []);

  useEffect(() => {
    loadTickets();
    const i = setInterval(loadTickets, 10000);
    return () => clearInterval(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.status, filters.accountId, filters.ticketType]);

  useEffect(() => {
    if (!selected) return;
    loadComments(selected.id);
    const i = setInterval(() => loadComments(selected.id), 10000);
    return () => clearInterval(i);
  }, [selected?.id]);

  const visiblePortalUsers = useMemo(
    () => portalUsers.filter((p) => p.accountId === createForm.accountId),
    [portalUsers, createForm.accountId]
  );

  const readAttachmentFile = (event: ChangeEvent<HTMLInputElement>, onLoad: (url: string) => void) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_TICKET_UPLOAD_BYTES) {
      event.target.value = '';
      setError('File size too large. Please use the Attachment URL field for files above 5MB.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setError('Upload failed. Please retry or use the Attachment URL field.');
    reader.onload = () => {
      onLoad(String(reader.result || ''));
      setError('');
    };
    reader.readAsDataURL(file);
  };

  const handleCreateAttachmentFile = (event: ChangeEvent<HTMLInputElement>) => {
    readAttachmentFile(event, (url) => setCreateForm((current) => ({ ...current, attachmentUrl: url })));
  };

  const handleSelectedAttachmentFile = (event: ChangeEvent<HTMLInputElement>) => {
    readAttachmentFile(event, (url) => setSelected((current) => current ? { ...current, attachmentUrl: url } : current));
  };

  const createTicket = async (e: FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/support-tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(createForm),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to create ticket');
    setShowCreate(false);
    setCreateForm({ title: '', description: '', accountId: '', portalUserId: '', ticketType: 'issue', priority: 'Medium', attachmentUrl: '', assignedTo: '', tags: '' });
    await loadTickets();
  };

  const saveTicket = async () => {
    if (!selected) return;
    const res = await fetch(`/api/support-tickets/${selected.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selected),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to save ticket');
    setSelected(data);
    await loadTickets();
  };

  const addComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !commentBody.trim()) return;
    const res = await fetch(`/api/support-tickets/${selected.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: commentBody.trim(), attachmentUrl: commentAttachment || null }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to add comment');
    setCommentBody('');
    setCommentAttachment('');
    await loadComments(selected.id);
  };

  const saveCommentEdit = async (comment: Comment) => {
    const res = await fetch(`/api/support-tickets/${selected?.id}/comments/${comment.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: comment.body, attachmentUrl: comment.attachmentUrl || null }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to edit comment');
    setEditingCommentId(null);
    if (selected) await loadComments(selected.id);
  };

  const exportTickets = () => {
    const csv = Papa.unparse(tickets.map((t) => ({
      id: t.id,
      title: t.title,
      customer: t.accountName,
      workType: t.ticketType,
      status: t.status,
      priority: t.priority,
      assignee: t.assignedToName || '',
      updatedAt: new Date(t.updatedAt).toISOString(),
    })));
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tickets-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 pb-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-brand-ink">Ticketing</h1>
          <p className="text-zinc-500">Jira-style workflow for customer support and product requests.</p>
        </div>
        <div className="flex gap-2">
          <button id="tickets-export-btn" onClick={exportTickets} className="px-4 py-2 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50">Export</button>
          <button id="tickets-create-btn" onClick={() => setShowCreate(true)} className="px-4 py-2 rounded-lg bg-primary text-white hover:bg-primary/90">Create Ticket</button>
        </div>
      </div>

      {error && <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-sm">{error}</div>}

      <div className="bg-white p-4 rounded-xl border border-zinc-200 shadow-sm grid md:grid-cols-4 gap-2">
        <input id="tickets-search-input" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} placeholder="Search by title/customer..." className="px-3 py-2 border border-zinc-200 rounded-lg" />
        <select id="tickets-status-filter" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className="px-3 py-2 border border-zinc-200 rounded-lg">
          <option value="all">All Status</option>{STATUS_OPTIONS.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select id="tickets-customer-filter" value={filters.accountId} onChange={(e) => setFilters({ ...filters, accountId: e.target.value })} className="px-3 py-2 border border-zinc-200 rounded-lg">
          <option value="all">All Customers</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select id="tickets-type-filter" value={filters.ticketType} onChange={(e) => setFilters({ ...filters, ticketType: e.target.value })} className="px-3 py-2 border border-zinc-200 rounded-lg">
          <option value="all">All Work Types</option>{WORK_TYPES.map((w) => <option key={w} value={w}>{w}</option>)}
        </select>
      </div>

      <div className="bg-white rounded-xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="space-y-3 p-3 md:hidden">
          {loading && <div className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500">Loading tickets…</div>}
          {!loading && tickets.length === 0 && <div className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500">No tickets found.</div>}
          {!loading && tickets.map((t) => (
            <article key={t.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-mono text-zinc-500">{t.id.slice(0, 8)}</p>
                  <h3 className="mt-1 line-clamp-2 text-base font-semibold text-zinc-900">{t.title}</h3>
                </div>
                <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-1 text-xs font-semibold text-zinc-700">{t.status}</span>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Customer</dt><dd className="mt-1 text-zinc-800">{t.accountName}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Priority</dt><dd className="mt-1 text-zinc-800">{t.priority}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Work Type</dt><dd className="mt-1 capitalize text-zinc-800">{t.ticketType.replace('_', ' ')}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Updated</dt><dd className="mt-1 text-zinc-800">{new Date(t.updatedAt).toLocaleDateString()}</dd></div>
              </dl>
              <button type="button" onClick={() => setSelected(t)} className="mt-4 w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90">Open ticket</button>
            </article>
          ))}
        </div>
        <div className="hidden md:block">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-zinc-600">
            <tr>
              {['Ticket ID', 'Title', 'Customer Name', 'Work Type', 'Status', 'Priority', 'Last Updated'].map((h) => (
                <th key={h} className="px-4 py-3 text-left font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {!loading && tickets.map((t) => (
              <tr key={t.id} className="hover:bg-primary/5 cursor-pointer ticket-row" onClick={() => setSelected(t)}>
                <td className="px-4 py-3 font-mono text-xs">{t.id.slice(0, 8)}</td>
                <td className="px-4 py-3 font-medium">{t.title}</td>
                <td className="px-4 py-3">{t.accountName}</td>
                <td className="px-4 py-3 capitalize">{t.ticketType.replace('_', ' ')}</td>
                <td className="px-4 py-3">{t.status}</td>
                <td className="px-4 py-3">{t.priority}</td>
                <td className="px-4 py-3">{new Date(t.updatedAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {(showCreate || selected) && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4">
          <div className="w-full max-w-6xl bg-white rounded-2xl shadow-2xl border border-zinc-200 max-h-[90vh] overflow-y-auto">
            {showCreate && (
              <form id="create-ticket-modal" onSubmit={createTicket} className="p-6 space-y-4">
                <div className="flex items-center justify-between"><h2 className="text-xl font-bold text-brand-ink">Create Ticket</h2><button type="button" onClick={() => setShowCreate(false)}>✕</button></div>
                <input id="create-ticket-title" required value={createForm.title} onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })} placeholder="Title" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                <textarea id="create-ticket-description" value={createForm.description} onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })} placeholder="Description" className="w-full px-3 py-2 border border-zinc-200 rounded-lg min-h-28" />
                <div className="grid md:grid-cols-3 gap-3">
                  <select id="create-ticket-customer" required value={createForm.accountId} onChange={(e) => setCreateForm({ ...createForm, accountId: e.target.value, portalUserId: '' })} className="px-3 py-2 border border-zinc-200 rounded-lg">
                    <option value="">Customer</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <select id="create-ticket-requester" required value={createForm.portalUserId} onChange={(e) => setCreateForm({ ...createForm, portalUserId: e.target.value })} className="px-3 py-2 border border-zinc-200 rounded-lg">
                    <option value="">{createForm.accountId ? 'Customer Contact' : 'Select customer first'}</option>{visiblePortalUsers.map((u) => <option key={`${u.source || 'portal'}-${u.id}`} value={u.id}>{u.name}{u.email ? ` (${u.email})` : ''}</option>)}
                  </select>
                  <select id="create-ticket-type" value={createForm.ticketType} onChange={(e) => setCreateForm({ ...createForm, ticketType: e.target.value })} className="px-3 py-2 border border-zinc-200 rounded-lg">
                    {WORK_TYPES.map((w) => <option key={w} value={w}>{w}</option>)}
                  </select>
                  <select id="create-ticket-priority" value={createForm.priority} onChange={(e) => setCreateForm({ ...createForm, priority: e.target.value })} className="px-3 py-2 border border-zinc-200 rounded-lg">
                    {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                  </select>
                  <select id="create-ticket-assignee" value={createForm.assignedTo} onChange={(e) => setCreateForm({ ...createForm, assignedTo: e.target.value })} className="px-3 py-2 border border-zinc-200 rounded-lg">
                    <option value="">Assign To</option>{assignees.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.role})</option>)}
                  </select>
                  <input id="create-ticket-tags" value={createForm.tags} onChange={(e) => setCreateForm({ ...createForm, tags: e.target.value })} placeholder="Tags (comma separated)" className="px-3 py-2 border border-zinc-200 rounded-lg" />
                </div>
                <div className="space-y-2">
                  <input id="create-ticket-attachment" value={createForm.attachmentUrl} onChange={(e) => setCreateForm({ ...createForm, attachmentUrl: e.target.value })} placeholder="Attachment URL" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                  <label className="block rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                    Upload File (optional, max 5MB)
                    <input type="file" onChange={handleCreateAttachmentFile} className="mt-2 block w-full text-xs" />
                    <span className="mt-1 block text-zinc-500">Use Attachment URL for files above 5MB.</span>
                  </label>
                </div>
                <button id="create-ticket-submit" className="px-4 py-2 rounded-lg bg-primary text-white">Create Ticket</button>
              </form>
            )}

            {selected && (
              <div id="ticket-detail-modal" className="p-6 grid lg:grid-cols-[2fr_1fr] gap-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between"><h2 className="text-xl font-bold text-brand-ink">Ticket Details</h2><button onClick={() => setSelected(null)}>✕</button></div>
                  <input value={selected.title} onChange={(e) => setSelected({ ...selected, title: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                  <textarea value={selected.description || ''} onChange={(e) => setSelected({ ...selected, description: e.target.value })} className="w-full min-h-40 px-3 py-2 border border-zinc-200 rounded-lg" />
                  <div className="space-y-2">
                    <input value={selected.attachmentUrl || ''} onChange={(e) => setSelected({ ...selected, attachmentUrl: e.target.value })} placeholder="Attachment URL" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                    <label className="block rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                      Upload File (optional, max 5MB)
                      <input type="file" onChange={handleSelectedAttachmentFile} className="mt-2 block w-full text-xs" />
                      <span className="mt-1 block text-zinc-500">Use Attachment URL for files above 5MB.</span>
                    </label>
                  </div>
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 space-y-3">
                    <h3 className="font-semibold text-zinc-800">Comments</h3>
                    <form onSubmit={addComment} className="space-y-2">
                      <textarea value={commentBody} onChange={(e) => setCommentBody(e.target.value)} placeholder="Write a comment..." className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                      <input value={commentAttachment} onChange={(e) => setCommentAttachment(e.target.value)} placeholder="Attachment URL (optional)" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                      <button className="px-3 py-2 rounded-lg bg-primary text-white text-sm">Add Comment</button>
                    </form>
                    <div className="space-y-2">
                      {comments.map((c) => (
                        <div key={c.id} className="p-3 rounded-lg bg-white border border-zinc-200">
                          <div className="text-xs text-zinc-500 flex justify-between">
                            <span>{c.authorName} · {c.authorRole}</span><span>{new Date(c.createdAt).toLocaleString()}</span>
                          </div>
                          {editingCommentId === c.id ? (
                            <div className="space-y-2 mt-2">
                              <textarea value={c.body} onChange={(e) => setComments((prev) => prev.map((x) => x.id === c.id ? { ...x, body: e.target.value } : x))} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                              <input value={c.attachmentUrl || ''} onChange={(e) => setComments((prev) => prev.map((x) => x.id === c.id ? { ...x, attachmentUrl: e.target.value } : x))} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                              <button type="button" onClick={() => saveCommentEdit(c)} className="px-2 py-1 bg-primary text-white rounded text-xs">Save</button>
                            </div>
                          ) : (
                            <>
                              <p className="mt-2 text-sm">{c.body}</p>
                              {c.attachmentUrl && <a href={c.attachmentUrl} target="_blank" rel="noreferrer" className="text-xs text-primary underline">Attachment</a>}
                              <button type="button" onClick={() => setEditingCommentId(c.id)} className="ml-3 text-xs text-zinc-600 underline">Edit</button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="space-y-3 bg-zinc-50 p-4 rounded-xl border border-zinc-200 h-fit">
                  <h3 className="font-semibold text-zinc-800">Ticket Properties</h3>
                  <label className="text-xs text-zinc-500">Status</label>
                  <select id="ticket-detail-status" value={selected.status} onChange={(e) => setSelected({ ...selected, status: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg">{STATUS_OPTIONS.map((s) => <option key={s}>{s}</option>)}</select>
                  <label className="text-xs text-zinc-500">Customer</label>
                  <select id="ticket-detail-customer" value={selected.accountId} onChange={(e) => setSelected({ ...selected, accountId: e.target.value, accountName: accounts.find((a) => a.id === e.target.value)?.name || selected.accountName })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                  <label className="text-xs text-zinc-500">Work Type</label>
                  <select id="ticket-detail-type" value={selected.ticketType} onChange={(e) => setSelected({ ...selected, ticketType: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg">{WORK_TYPES.map((w) => <option key={w} value={w}>{w}</option>)}</select>
                  <label className="text-xs text-zinc-500">Priority</label>
                  <select id="ticket-detail-priority" value={selected.priority} onChange={(e) => setSelected({ ...selected, priority: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg">{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>
                  <label className="text-xs text-zinc-500">Assigned To</label>
                  <select id="ticket-detail-assignee" value={selected.assignedTo || ''} onChange={(e) => setSelected({ ...selected, assignedTo: e.target.value || null })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg">
                    <option value="">Unassigned</option>{assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <label className="text-xs text-zinc-500">Tags</label>
                  <input value={selected.tags || ''} onChange={(e) => setSelected({ ...selected, tags: e.target.value })} className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
                  <p className="text-xs text-zinc-500">Created: {new Date(selected.createdAt).toLocaleString()}</p>
                  <p className="text-xs text-zinc-500">Last Updated: {new Date(selected.updatedAt).toLocaleString()}</p>
                  <button id="ticket-detail-save" onClick={saveTicket} className="w-full px-4 py-2 rounded-lg bg-primary text-white">Save Changes</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
