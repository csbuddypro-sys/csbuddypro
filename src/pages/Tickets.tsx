import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth';
import { exportToCSV } from '../lib/csv';

type TicketRow = {
  id: string;
  accountName: string;
  portalUserName: string;
  portalUserEmail: string;
  title: string;
  description: string | null;
  ticketType: 'issue' | 'task' | 'feature_request' | string;
  priority: 'Low' | 'Medium' | 'High' | 'Urgent' | string;
  status: 'Open' | 'In Progress' | 'Resolved' | 'Closed' | string;
  accountTier?: string;
  slaDays?: number;
  slaDueAt?: string;
  slaBreached?: boolean;
  createdAt: string;
  updatedAt: string;
};

export default function Tickets() {
  const { user } = useAuth();
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [filters, setFilters] = useState({ search: '', status: 'all', priority: 'all', ticketType: 'all' });
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [portalUsers, setPortalUsers] = useState<Array<{ id: string; accountId: string; name: string; email: string }>>([]);
  const [newTicket, setNewTicket] = useState({
    accountId: '',
    portalUserId: '',
    title: '',
    description: '',
    ticketType: 'issue',
    priority: 'Medium',
  });

  const loadTickets = async () => {
    setLoading(true);
    const query = new URLSearchParams();
    if (filters.search.trim()) query.set('search', filters.search.trim());
    if (filters.status !== 'all') query.set('status', filters.status);
    if (filters.priority !== 'all') query.set('priority', filters.priority);
    if (filters.ticketType !== 'all') query.set('ticketType', filters.ticketType);
    const res = await fetch(`/api/support-tickets?${query.toString()}`);
    const data = await res.json();
    setTickets(Array.isArray(data) ? data : []);
    setLoading(false);
  };

  useEffect(() => {
    loadTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.status, filters.priority, filters.ticketType]);

  useEffect(() => {
    const loadOptions = async () => {
      const res = await fetch('/api/support-ticket-options');
      const data = await res.json();
      setAccounts(Array.isArray(data?.accounts) ? data.accounts : []);
      setPortalUsers(Array.isArray(data?.portalUsers) ? data.portalUsers : []);
    };
    loadOptions();
  }, []);

  const statusOptions = ['Open', 'In Progress', 'Resolved', 'Closed'];
  const priorityOptions = ['Low', 'Medium', 'High', 'Urgent'];

  const statusSummary = useMemo(() => ({
    open: tickets.filter(t => t.status === 'Open').length,
    inProgress: tickets.filter(t => t.status === 'In Progress').length,
    resolved: tickets.filter(t => t.status === 'Resolved').length,
    urgent: tickets.filter(t => t.priority === 'Urgent').length,
  }), [tickets]);

  const updateTicket = async (id: string, patch: Partial<Pick<TicketRow, 'status' | 'priority'>>) => {
    setUpdatingId(id);
    const res = await fetch(`/api/support-tickets/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      alert('Failed to update ticket');
      setUpdatingId(null);
      return;
    }
    const updated = await res.json();
    setTickets((prev) => prev.map(t => t.id === id ? { ...t, ...updated } : t));
    setUpdatingId(null);
  };

  const onSearch = async (e: FormEvent) => {
    e.preventDefault();
    await loadTickets();
  };

  const visiblePortalUsers = portalUsers.filter((u) => u.accountId === newTicket.accountId);

  const createTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTicket.accountId || !newTicket.portalUserId || !newTicket.title.trim()) return;
    const res = await fetch('/api/support-tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...newTicket,
        title: newTicket.title.trim(),
        description: newTicket.description.trim(),
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err?.error || 'Failed to create ticket');
      return;
    }
    setNewTicket({
      accountId: '',
      portalUserId: '',
      title: '',
      description: '',
      ticketType: 'issue',
      priority: 'Medium',
    });
    await loadTickets();
  };

  const exportTickets = () => {
    const rows = tickets.map((t) => ({
      Account: t.accountName,
      Ticket: t.title,
      Description: t.description || '',
      Type: t.ticketType,
      Priority: t.priority,
      Status: t.status,
      Requester: `${t.portalUserName || ''} ${t.portalUserEmail ? `<${t.portalUserEmail}>` : ''}`.trim(),
      Tier: t.accountTier || '',
      'SLA Days': t.slaDays || '',
      'SLA Due': t.slaDueAt ? new Date(t.slaDueAt).toISOString() : '',
      'SLA Breached': t.slaBreached ? 'Yes' : 'No',
      CreatedAt: new Date(t.createdAt).toISOString(),
      UpdatedAt: new Date(t.updatedAt).toISOString(),
    }));
    exportToCSV(rows, 'ticket_report');
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Ticket Queue</h1>
          <p className="text-zinc-500 mt-1">
            {user?.role === 'admin'
              ? 'Track and prioritize all support tickets across accounts.'
              : 'Track and prioritize support tickets for your managed accounts.'}
          </p>
        </div>
        <button onClick={exportTickets} className="px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50">
          Export Tickets
        </button>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
        <h2 className="text-lg font-semibold text-zinc-900">Create Ticket on Behalf of Customer</h2>
        <form onSubmit={createTicket} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <select
            value={newTicket.accountId}
            onChange={(e) => setNewTicket({ ...newTicket, accountId: e.target.value, portalUserId: '' })}
            className="px-4 py-2 border border-zinc-200 rounded-lg"
          >
            <option value="">Select account</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select
            value={newTicket.portalUserId}
            onChange={(e) => setNewTicket({ ...newTicket, portalUserId: e.target.value })}
            className="px-4 py-2 border border-zinc-200 rounded-lg"
            disabled={!newTicket.accountId}
          >
            <option value="">Select customer contact</option>
            {visiblePortalUsers.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
          </select>
          <input
            value={newTicket.title}
            onChange={(e) => setNewTicket({ ...newTicket, title: e.target.value })}
            placeholder="Ticket title"
            className="md:col-span-2 px-4 py-2 border border-zinc-200 rounded-lg"
          />
          <select value={newTicket.ticketType} onChange={(e) => setNewTicket({ ...newTicket, ticketType: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg">
            <option value="issue">Issue</option>
            <option value="task">Task</option>
            <option value="feature_request">Feature Request</option>
          </select>
          <div className="flex flex-col md:flex-row gap-2 md:col-span-2">
            <select value={newTicket.priority} onChange={(e) => setNewTicket({ ...newTicket, priority: e.target.value })} className="flex-1 px-4 py-2 border border-zinc-200 rounded-lg min-w-0">
              {priorityOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <button
              type="submit"
              className="px-4 py-2 bg-primary text-white rounded-lg disabled:opacity-50 w-full md:w-auto"
              disabled={!newTicket.accountId || !newTicket.portalUserId || !newTicket.title.trim()}
            >
              Create
            </button>
          </div>
          <textarea
            value={newTicket.description}
            onChange={(e) => setNewTicket({ ...newTicket, description: e.target.value })}
            placeholder="Description (optional)"
            className="md:col-span-6 px-4 py-2 border border-zinc-200 rounded-lg"
          />
        </form>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white border border-zinc-200 rounded-xl p-4"><p className="text-xs text-zinc-500">Open</p><p className="text-2xl font-bold text-zinc-900">{statusSummary.open}</p></div>
        <div className="bg-white border border-zinc-200 rounded-xl p-4"><p className="text-xs text-zinc-500">In Progress</p><p className="text-2xl font-bold text-zinc-900">{statusSummary.inProgress}</p></div>
        <div className="bg-white border border-zinc-200 rounded-xl p-4"><p className="text-xs text-zinc-500">Resolved</p><p className="text-2xl font-bold text-zinc-900">{statusSummary.resolved}</p></div>
        <div className="bg-white border border-zinc-200 rounded-xl p-4"><p className="text-xs text-zinc-500">Urgent</p><p className="text-2xl font-bold text-rose-600">{statusSummary.urgent}</p></div>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
        <form onSubmit={onSearch} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <input
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            placeholder="Search by title, description, account"
            className="md:col-span-2 px-4 py-2 border border-zinc-200 rounded-lg"
          />
          <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg">
            <option value="all">All statuses</option>
            {statusOptions.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg">
            <option value="all">All priorities</option>
            {priorityOptions.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <div className="flex flex-col md:flex-row gap-2">
            <select value={filters.ticketType} onChange={(e) => setFilters({ ...filters, ticketType: e.target.value })} className="flex-1 px-4 py-2 border border-zinc-200 rounded-lg min-w-0">
              <option value="all">All types</option>
              <option value="issue">Issue</option>
              <option value="task">Task</option>
              <option value="feature_request">Feature Request</option>
            </select>
            <button type="submit" className="px-4 py-2 bg-primary text-white rounded-lg w-full md:w-auto">Search</button>
          </div>
        </form>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-zinc-50 text-zinc-500 uppercase text-xs tracking-wider">
                <th className="px-4 py-3 font-semibold">Ticket</th>
                <th className="px-4 py-3 font-semibold">Account</th>
                <th className="px-4 py-3 font-semibold">Requester</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Priority</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">SLA</th>
                <th className="px-4 py-3 font-semibold">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {!loading && tickets.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">No tickets found for the current filters.</td>
                </tr>
              )}
              {tickets.map((t) => (
                <tr key={t.id} className="hover:bg-zinc-50">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-zinc-900">{t.title}</p>
                    {t.description && <p className="text-xs text-zinc-500 mt-1 line-clamp-2">{t.description}</p>}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">{t.accountName}</td>
                  <td className="px-4 py-3 text-zinc-700">
                    <p>{t.portalUserName}</p>
                    <p className="text-xs text-zinc-500">{t.portalUserEmail}</p>
                  </td>
                  <td className="px-4 py-3 text-zinc-700">{t.ticketType}</td>
                    <td className="px-4 py-3">
                      <select
                      value={t.priority}
                      disabled={updatingId === t.id}
                      onChange={(e) => updateTicket(t.id, { priority: e.target.value })}
                      className="px-2 py-1 border border-zinc-200 rounded-md"
                    >
                      {priorityOptions.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={t.status}
                      disabled={updatingId === t.id}
                      onChange={(e) => updateTicket(t.id, { status: e.target.value })}
                      className="px-2 py-1 border border-zinc-200 rounded-md"
                    >
                      {statusOptions.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <div className={`text-xs font-semibold ${t.slaBreached ? 'text-rose-600' : 'text-zinc-600'}`}>
                        {t.slaDueAt ? (
                          <>
                            {t.slaDays || '-'}d · due {new Date(t.slaDueAt).toLocaleDateString()}
                          </>
                        ) : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-500">{new Date(t.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
