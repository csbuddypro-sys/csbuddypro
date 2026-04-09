import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

type Ticket = {
  id: string;
  title: string;
  description: string | null;
  ticketType: string;
  priority: string;
  status: string;
  accountName?: string;
  createdAt: string;
};

export default function TicketDetail() {
  const { id } = useParams();
  const location = useLocation();
  const isPortal = location.pathname.startsWith('/portal/');
  const base = isPortal ? '/api/portal/tickets' : '/api/support-tickets';
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const res = await fetch(`${base}/${id}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error || 'Failed to load ticket');
      return;
    }
    setError('');
    setTicket(data);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isPortal]);

  const save = async () => {
    if (!ticket) return;
    setSaving(true);
    const res = await fetch(`${base}/${ticket.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: ticket.title,
        description: ticket.description,
        ticketType: ticket.ticketType,
        priority: ticket.priority,
        status: ticket.status,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(data?.error || 'Failed to save ticket');
      return;
    }
    setError('');
    setTicket(data);
  };

  if (!ticket) return <div className="p-6 text-zinc-500">{error || 'Loading ticket...'}</div>;

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-brand-ink">Ticket Detail</h1>
        <Link to={isPortal ? '/portal' : '/tickets'} className="text-primary underline text-sm">Back</Link>
      </div>
      {error && <div className="p-3 text-sm bg-rose-50 border border-rose-200 text-rose-700 rounded">{error}</div>}
      <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
        <input value={ticket.title} onChange={(e) => setTicket({ ...ticket, title: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <textarea value={ticket.description || ''} onChange={(e) => setTicket({ ...ticket, description: e.target.value })} className="w-full px-4 py-2 border border-zinc-200 rounded-lg min-h-28" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <select value={ticket.ticketType} onChange={(e) => setTicket({ ...ticket, ticketType: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg">
            <option value="issue">Issue</option>
            <option value="task">Task</option>
            <option value="feature_request">Feature Request</option>
          </select>
          <select value={ticket.priority} onChange={(e) => setTicket({ ...ticket, priority: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg">
            <option>Low</option><option>Medium</option><option>High</option><option>Urgent</option>
          </select>
          <select value={ticket.status} onChange={(e) => setTicket({ ...ticket, status: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg">
            <option>Open</option><option>In Progress</option><option>Resolved</option><option>Closed</option>
          </select>
        </div>
        <button onClick={save} disabled={saving} className="px-4 py-2 bg-primary text-white rounded-lg disabled:opacity-50">{saving ? 'Saving...' : 'Save Ticket'}</button>
      </div>
    </div>
  );
}
