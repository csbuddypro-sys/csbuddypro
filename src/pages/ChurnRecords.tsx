import { useState, useEffect } from 'react';
import {
  Download, Search, TrendingDown, AlertTriangle,
  Plus, Trash2, X, ChevronRight
} from 'lucide-react';
import { useAuth } from '../auth';
import { exportToCSV } from '../lib/csv';
import { format } from 'date-fns';
import { motion } from 'motion/react';

interface ChurnRecord {
  id: string;
  accountId: string;
  accountName: string;
  csmId: string;
  csmName: string;
  churnDate: string;
  reason: string;
  arrLost: string;
  mrrLost: string;
  quarter: string;
  notes: string | null;
}

const CHURN_REASONS = [
  'Budget cuts',
  'Competitor switch',
  'Product fit',
  'Acquisition',
  'Price increase',
  'Lack of adoption',
  'Poor support experience',
  'Company shutdown',
  'Other',
];

const QUARTERS = ['Q1 2025', 'Q2 2025', 'Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026'];

export default function ChurnRecords() {
  const { user } = useAuth();
  const [records, setRecords]     = useState<ChurnRecord[]>([]);
  const [accounts, setAccounts]   = useState<any[]>([]);
  const [loading, setLoading]     = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [deleting, setDeleting]   = useState<string | null>(null);
  const [saving, setSaving]       = useState(false);

  const [form, setForm] = useState({
    accountId: '',
    churnDate: format(new Date(), 'yyyy-MM-dd'),
    reason: '',
    arrLost: '',
    mrrLost: '',
    quarter: '',
    notes: '',
  });

  const fetchRecords = async () => {
    try {
      const res = await fetch('/api/churn-records');
      if (res.ok) {
        const data = await res.json();
        setRecords(data);
      }
    } catch (err) {
      console.error('Failed to fetch churn records', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchAccounts = async () => {
    try {
      const res = await fetch('/api/accounts');
      if (res.ok) setAccounts(await res.json());
    } catch (err) {
      console.error('Failed to fetch accounts', err);
    }
  };

  useEffect(() => {
    fetchRecords();
    if (user?.role === 'admin') fetchAccounts();
  }, []);

  const handleAdd = async () => {
    if (!form.accountId || !form.reason || !form.churnDate) return;
    setSaving(true);
    try {
      const res = await fetch('/api/churn-records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        setShowModal(false);
        setForm({ accountId: '', churnDate: format(new Date(), 'yyyy-MM-dd'), reason: '', arrLost: '', mrrLost: '', quarter: '', notes: '' });
        fetchRecords();
      }
    } catch (err) {
      console.error('Failed to add churn record', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this churn record? This cannot be undone.')) return;
    setDeleting(id);
    try {
      const res = await fetch(`/api/churn-records/${id}`, { method: 'DELETE' });
      if (res.ok) fetchRecords();
    } catch (err) {
      console.error('Failed to delete churn record', err);
    } finally {
      setDeleting(null);
    }
  };

  const handleExport = () => {
    const data = filteredRecords.map(r => ({
      Account:    r.accountName,
      CSM:        r.csmName,
      Date:       format(new Date(r.churnDate), 'dd MMM yyyy'),
      Reason:     r.reason,
      'ARR Lost': `$${Number(r.arrLost || 0).toLocaleString()}`,
      'MRR Lost': `$${Number(r.mrrLost || 0).toLocaleString()}`,
      Quarter:    r.quarter,
      Notes:      r.notes || '',
    }));
    exportToCSV(data, `churn_records_${format(new Date(), 'yyyy-MM-dd')}.csv`);
  };

  const filteredRecords = records.filter(r =>
    (r.accountName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (r.reason      || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (r.csmName     || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const totalArrLost   = records.reduce((s, r) => s + Number(r.arrLost || 0), 0);
  const topReason      = (() => {
    const counts: Record<string, number> = {};
    records.forEach(r => { counts[r.reason] = (counts[r.reason] || 0) + 1; });
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';
  })();

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Churn Records</h1>
          <p className="text-zinc-500 mt-1">Historical log of churned accounts and reasons.</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
          {user?.role === 'admin' && (
            <button
              onClick={() => setShowModal(true)}
              className="flex items-center gap-2 px-4 py-2 bg-zinc-900 text-white rounded-lg text-sm font-bold hover:bg-zinc-700 transition-colors"
            >
              <Plus className="w-4 h-4" /> Log Churn
            </button>
          )}
        </div>
      </div>

      {/* ── Stats ── */}
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-zinc-200 p-5">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-9 h-9 rounded-xl bg-rose-100 flex items-center justify-center">
              <TrendingDown className="w-4 h-4 text-rose-600" />
            </div>
            <span className="text-sm text-zinc-500 font-medium">Total ARR Lost</span>
          </div>
          <p className="text-2xl font-bold text-zinc-900">${totalArrLost.toLocaleString()}</p>
        </div>
        <div className="bg-white rounded-2xl border border-zinc-200 p-5">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            </div>
            <span className="text-sm text-zinc-500 font-medium">Top Churn Reason</span>
          </div>
          <p className="text-2xl font-bold text-zinc-900">{topReason}</p>
        </div>
        <div className="bg-white rounded-2xl border border-zinc-200 p-5">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-9 h-9 rounded-xl bg-zinc-100 flex items-center justify-center">
              <ChevronRight className="w-4 h-4 text-zinc-600" />
            </div>
            <span className="text-sm text-zinc-500 font-medium">Total Churned</span>
          </div>
          <p className="text-2xl font-bold text-zinc-900">{records.length} accounts</p>
        </div>
      </div>

      {/* ── Search ── */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
        <input
          type="text"
          placeholder="Search by account, reason, or CSM..."
          value={searchTerm}
          onChange={e => setSearchTerm(e.target.value)}
          className="w-full pl-10 pr-4 py-2.5 bg-white border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
        />
      </div>

      {/* ── Table ── */}
      <div className="bg-white rounded-2xl border border-zinc-200 overflow-hidden">
        {filteredRecords.length === 0 ? (
          <div className="py-16 text-center text-zinc-400">
            <TrendingDown className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="font-medium">No churn records found</p>
            {user?.role === 'admin' && (
              <button onClick={() => setShowModal(true)} className="mt-3 text-sm text-primary underline">
                Log your first churn record
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-100 bg-zinc-50">
                <th className="text-left px-5 py-3 text-xs font-bold text-zinc-500 uppercase tracking-wide">Account</th>
                <th className="text-left px-5 py-3 text-xs font-bold text-zinc-500 uppercase tracking-wide">CSM</th>
                <th className="text-left px-5 py-3 text-xs font-bold text-zinc-500 uppercase tracking-wide">Churn Date</th>
                <th className="text-left px-5 py-3 text-xs font-bold text-zinc-500 uppercase tracking-wide">Reason</th>
                <th className="text-left px-5 py-3 text-xs font-bold text-zinc-500 uppercase tracking-wide">ARR Lost</th>
                <th className="text-left px-5 py-3 text-xs font-bold text-zinc-500 uppercase tracking-wide">Quarter</th>
                {user?.role === 'admin' && <th className="px-5 py-3" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-50">
              {filteredRecords.map(record => (
                <motion.tr
                  key={record.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="hover:bg-zinc-50/60 transition-colors"
                >
                  <td className="px-5 py-4 font-semibold text-zinc-900">{record.accountName}</td>
                  <td className="px-5 py-4 text-zinc-600">{record.csmName || '—'}</td>
                  <td className="px-5 py-4 text-zinc-600">
                    {record.churnDate ? format(new Date(record.churnDate), 'dd MMM yyyy') : '—'}
                  </td>
                  <td className="px-5 py-4">
                    <span className="px-2.5 py-1 bg-rose-50 text-rose-700 rounded-full text-xs font-semibold">
                      {record.reason}
                    </span>
                  </td>
                  <td className="px-5 py-4 font-bold text-rose-600">
                    ${Number(record.arrLost || 0).toLocaleString()}
                  </td>
                  <td className="px-5 py-4 text-zinc-500">{record.quarter || '—'}</td>
                  {user?.role === 'admin' && (
                    <td className="px-5 py-4">
                      <button
                        onClick={() => handleDelete(record.id)}
                        disabled={deleting === record.id}
                        className="p-1.5 text-zinc-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  )}
                </motion.tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* ── Add Churn Modal ── */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden"
          >
            <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-zinc-900">Log Churn Record</h2>
              <button onClick={() => setShowModal(false)} className="p-2 hover:bg-zinc-100 rounded-full">
                <X className="w-5 h-5 text-zinc-400" />
              </button>
            </div>

            <div className="p-8 space-y-5">
              {/* Account */}
              <div>
                <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                  Account <span className="text-red-500">*</span>
                </label>
                <select
                  value={form.accountId}
                  onChange={e => setForm({ ...form, accountId: e.target.value })}
                  className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                >
                  <option value="">Select account...</option>
                  {accounts.map(a => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>

              {/* Churn Date + Quarter */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                    Churn Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={form.churnDate}
                    onChange={e => setForm({ ...form, churnDate: e.target.value })}
                    className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">Quarter</label>
                  <select
                    value={form.quarter}
                    onChange={e => setForm({ ...form, quarter: e.target.value })}
                    className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                  >
                    <option value="">Select...</option>
                    {QUARTERS.map(q => <option key={q} value={q}>{q}</option>)}
                  </select>
                </div>
              </div>

              {/* Reason */}
              <div>
                <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                  Churn Reason <span className="text-red-500">*</span>
                </label>
                <select
                  value={form.reason}
                  onChange={e => setForm({ ...form, reason: e.target.value })}
                  className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                >
                  <option value="">Select reason...</option>
                  {CHURN_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>

              {/* ARR + MRR */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">ARR Lost ($)</label>
                  <input
                    type="number"
                    placeholder="e.g. 50000"
                    value={form.arrLost}
                    onChange={e => setForm({ ...form, arrLost: e.target.value })}
                    className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">MRR Lost ($)</label>
                  <input
                    type="number"
                    placeholder="e.g. 4200"
                    value={form.mrrLost}
                    onChange={e => setForm({ ...form, mrrLost: e.target.value })}
                    className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                  />
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">Notes</label>
                <textarea
                  placeholder="Additional context about this churn..."
                  value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })}
                  rows={3}
                  className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none resize-none"
                />
              </div>
            </div>

            <div className="px-8 py-5 border-t border-zinc-100 flex gap-3">
              <button
                onClick={() => setShowModal(false)}
                className="flex-1 py-2.5 bg-zinc-100 text-zinc-700 rounded-xl text-sm font-bold hover:bg-zinc-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleAdd}
                disabled={saving || !form.accountId || !form.reason || !form.churnDate}
                className="flex-1 py-2.5 bg-zinc-900 text-white rounded-xl text-sm font-bold hover:bg-zinc-700 transition-colors disabled:opacity-40"
              >
                {saving ? 'Saving...' : 'Log Churn'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
