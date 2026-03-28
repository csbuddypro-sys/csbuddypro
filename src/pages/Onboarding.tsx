import { useState, useEffect, useMemo, type FormEvent } from 'react';
import { Plus, Search, Download, RefreshCw, X, CheckCircle2, Clock, AlertCircle } from 'lucide-react';
import { useAuth } from '../auth';
import { exportToCSV } from '../lib/csv';

interface OnboardingRecord {
  id: string;
  accountId: string;
  accountName: string;
  csmName?: string;
  stage: string;
  kickoffDate?: string | null;
  goLiveDate?: string | null;
  targetGoLive?: string | null;
  notes?: string | null;
  completedAt?: string | null;
}

interface Account {
  id: string;
  name: string;
  status: string;
}

const STAGES = [
  'Contract Signed',
  'Kickoff Done',
  'Onboarding in Progress',
  'Data Migration Done',
  'Training Done',
  'Go-Live Pending',
  'Go Live Done',
];

const STAGE_COLOR: Record<string, string> = {
  'Contract Signed':     'bg-zinc-100 text-zinc-600',
  'Kickoff Done':        'bg-blue-100 text-blue-700',
  'Onboarding in Progress': 'bg-indigo-100 text-indigo-700',
  'Data Migration Done': 'bg-violet-100 text-violet-700',
  'Training Done':       'bg-amber-100 text-amber-700',
  'Go-Live Pending':     'bg-orange-100 text-orange-700',
  'Go Live Done':        'bg-emerald-100 text-emerald-700',
};

export default function Onboarding() {
  const user = useAuth();
  const [records, setRecords] = useState<OnboardingRecord[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const emptyForm = {
    accountId: '',
    stage: 'Contract Signed',
    kickoffDate: '',
    targetGoLive: '',
    goLiveDate: '',
    notes: '',
  };
  const [form, setForm] = useState(emptyForm);

  // Fetch all accounts in onboarding stages
  const fetchRecords = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/accounts');
      const data = await res.json();
      if (!Array.isArray(data)) return;

      // Filter accounts that are in onboarding-related statuses (supports legacy + custom labels)
      const filtered = data.filter((a: any) => {
        const normalizedStatus = String(a.status || '').toLowerCase().trim();
        return (
          normalizedStatus === 'onboarding' ||
          normalizedStatus.includes('onboarding') ||
          normalizedStatus.includes('kickoff') ||
          normalizedStatus.includes('go-live') ||
          normalizedStatus.includes('go live')
        );
      });

      // Fetch onboarding detail for each account
      const details = await Promise.all(
        filtered.map(async (acc: any) => {
          try {
            const r = await fetch(`/api/accounts/${acc.id}/onboarding`);
            const detail = await r.json();
            return {
              id: detail?.id ?? acc.id,
              accountId: acc.id,
              accountName: acc.name,
              csmName: acc.csmName ?? 'Unassigned',
              stage: detail?.stage ?? acc.status,
              kickoffDate: detail?.kickoffDate ?? null,
              goLiveDate: detail?.goLiveDate ?? null,
              targetGoLive: detail?.targetGoLive ?? null,
              notes: detail?.notes ?? null,
              completedAt: detail?.completedAt ?? null,
            };
          } catch {
            return {
              id: acc.id,
              accountId: acc.id,
              accountName: acc.name,
              csmName: acc.csmName ?? 'Unassigned',
              stage: acc.status,
              kickoffDate: null, goLiveDate: null,
              targetGoLive: null, notes: null, completedAt: null,
            };
          }
        })
      );
      setRecords(details);
    } catch (err) {
      console.error('Error fetching onboarding', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchAccounts = async () => {
    try {
      const res = await fetch('/api/accounts');
      const data = await res.json();
      if (Array.isArray(data)) setAccounts(data);
    } catch (err) {
      console.error('Error fetching accounts', err);
    }
  };

  useEffect(() => {
    fetchRecords();
    fetchAccounts();
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEdit = (rec: OnboardingRecord) => {
    setEditingId(rec.accountId);
    setForm({
      accountId: rec.accountId,
      stage: rec.stage,
      kickoffDate: rec.kickoffDate?.split('T')[0] ?? '',
      targetGoLive: rec.targetGoLive?.split('T')[0] ?? '',
      goLiveDate: rec.goLiveDate?.split('T')[0] ?? '',
      notes: rec.notes ?? '',
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const accountId = editingId ?? form.accountId;
    try {
      const res = await fetch(`/api/accounts/${accountId}/onboarding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stage: form.stage,
          kickoffDate: form.kickoffDate || null,
          targetGoLive: form.targetGoLive || null,
          goLiveDate: form.goLiveDate || null,
          notes: form.notes || null,
        }),
      });

      if (res.ok) {
        setShowForm(false);
        fetchRecords();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'Failed to save onboarding record');
      }
    } catch (err) {
      console.error('Error saving onboarding', err);
      alert('An error occurred');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExport = () => {
    exportToCSV(
      filtered.map(r => ({
        Account: r.accountName,
        CSM: r.csmName,
        Stage: r.stage,
        'Kickoff Date': r.kickoffDate?.split('T')[0] ?? 'N/A',
        'Target Go-Live': r.targetGoLive?.split('T')[0] ?? 'N/A',
        'Go-Live Date': r.goLiveDate?.split('T')[0] ?? 'N/A',
        Notes: r.notes ?? '',
        Completed: r.completedAt ? 'Yes' : 'No',
      })),
      'onboarding-tracker'
    );
  };

  const filtered = useMemo(() =>
    records.filter(r =>
      !search ||
      r.accountName?.toLowerCase().includes(search.toLowerCase()) ||
      r.csmName?.toLowerCase().includes(search.toLowerCase()) ||
      r.stage?.toLowerCase().includes(search.toLowerCase())
    ),
    [records, search]
  );

  // Stats
  const stats = useMemo(() => ({
    total: records.length,
    completed: records.filter(r => r.stage === 'Go Live Done').length,
    inProgress: records.filter(r => r.stage !== 'Go Live Done').length,
    overdue: records.filter(r => {
      if (!r.targetGoLive) return false;
      return new Date(r.targetGoLive) < new Date() && r.stage !== 'Go Live Done';
    }).length,
  }), [records]);

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Onboarding Pipeline</h1>
          <p className="text-zinc-500 mt-1">
            Track customer implementation from contract to go-live
          </p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            onClick={openCreate}
            className="flex items-center gap-2 px-4 py-2 bg-zinc-900 text-white rounded-lg text-sm font-medium hover:bg-zinc-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
            New Onboarding
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Total', value: stats.total, icon: <RefreshCw className="w-5 h-5 text-zinc-500" />, color: 'bg-zinc-50' },
          { label: 'In Progress', value: stats.inProgress, icon: <Clock className="w-5 h-5 text-blue-500" />, color: 'bg-blue-50' },
          { label: 'Completed', value: stats.completed, icon: <CheckCircle2 className="w-5 h-5 text-emerald-500" />, color: 'bg-emerald-50' },
          { label: 'Overdue', value: stats.overdue, icon: <AlertCircle className="w-5 h-5 text-rose-500" />, color: 'bg-rose-50' },
        ].map(s => (
          <div key={s.label} className={`${s.color} rounded-2xl p-5 flex items-center gap-4`}>
            {s.icon}
            <div>
              <p className="text-2xl font-bold text-zinc-900">{s.value}</p>
              <p className="text-xs text-zinc-500">{s.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-zinc-100 flex items-center gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search account, CSM, stage…"
              className="w-full pl-10 pr-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
            />
          </div>
          <button
            onClick={fetchRecords}
            className="p-2 hover:bg-zinc-100 rounded-lg text-zinc-400 hover:text-zinc-700 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="p-8 space-y-4 animate-pulse">
            {[1,2,3].map(i => <div key={i} className="h-14 bg-zinc-100 rounded-xl" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-zinc-400">
            <CheckCircle2 className="w-10 h-10 mx-auto mb-3 opacity-40" />
            <p className="font-medium">No onboarding records found</p>
            <p className="text-sm mt-1">
              {search ? 'Try adjusting your search' : 'Set an account status to "Kickoff Pending" or "Onboarding in Progress" to see it here'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-zinc-50 text-zinc-500 text-xs uppercase tracking-wider">
                  <th className="px-6 py-4 font-semibold">Account</th>
                  <th className="px-6 py-4 font-semibold">Stage</th>
                  <th className="px-6 py-4 font-semibold">Kickoff Date</th>
                  <th className="px-6 py-4 font-semibold">Target Go-Live</th>
                  <th className="px-6 py-4 font-semibold">Notes</th>
                  <th className="px-6 py-4 font-semibold" />
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filtered.map(rec => {
                  const isOverdue = rec.targetGoLive &&
                    new Date(rec.targetGoLive) < new Date() &&
                    rec.stage !== 'Go Live Done';
                  return (
                    <tr
                      key={rec.accountId}
                      className="hover:bg-zinc-50 transition-colors group cursor-pointer"
                      onClick={() => openEdit(rec)}
                    >
                      <td className="px-6 py-4">
                        <div className="flex flex-col">
                          <span className="font-semibold text-zinc-900">{rec.accountName}</span>
                          <span className="text-xs text-zinc-500">{rec.csmName}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`px-2 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${STAGE_COLOR[rec.stage] ?? 'bg-zinc-100 text-zinc-600'}`}>
                          {rec.stage}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm text-zinc-600">
                        {rec.kickoffDate?.split('T')[0] ?? '–'}
                      </td>
                      <td className="px-6 py-4">
                        <span className={`text-sm ${isOverdue ? 'text-rose-600 font-bold' : 'text-zinc-600'}`}>
                          {rec.targetGoLive?.split('T')[0] ?? '–'}
                          {isOverdue && ' ⚠'}
                        </span>
                      </td>
                      <td className="px-6 py-4 max-w-[200px]">
                        <p className="text-xs text-zinc-400 truncate">{rec.notes ?? '–'}</p>
                      </td>
                      <td className="px-6 py-4 text-right opacity-0 group-hover:opacity-100">
                        <span className="text-xs text-primary font-bold">Edit →</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-zinc-900">
                {editingId ? 'Update Onboarding' : 'New Onboarding'}
              </h2>
              <button onClick={() => setShowForm(false)} className="p-2 hover:bg-zinc-100 rounded-full">
                <X className="w-5 h-5 text-zinc-400" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-8 space-y-5">
              {/* Account selector — only when creating new */}
              {!editingId && (
                <div className="space-y-1">
                  <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Account *</label>
                  <select
                    required
                    value={form.accountId}
                    onChange={e => setForm({ ...form, accountId: e.target.value })}
                    className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                  >
                    <option value="">Select account…</option>
                    {accounts.map(a => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Stage */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Stage *</label>
                <select
                  required
                  value={form.stage}
                  onChange={e => setForm({ ...form, stage: e.target.value })}
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                >
                  {STAGES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              {/* Kickoff Date */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Kickoff Date</label>
                  <input
                    type="date"
                    value={form.kickoffDate}
                    onChange={e => setForm({ ...form, kickoffDate: e.target.value })}
                    className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Target Go-Live</label>
                  <input
                    type="date"
                    value={form.targetGoLive}
                    onChange={e => setForm({ ...form, targetGoLive: e.target.value })}
                    className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                  />
                </div>
              </div>

              {/* Go-Live Date (only relevant near end of stages) */}
              {['Go-Live Pending', 'Go Live Done'].includes(form.stage) && (
                <div className="space-y-1">
                  <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Actual Go-Live Date</label>
                  <input
                    type="date"
                    value={form.goLiveDate}
                    onChange={e => setForm({ ...form, goLiveDate: e.target.value })}
                    className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                  />
                </div>
              )}

              {/* Notes */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Notes</label>
                <textarea
                  rows={3}
                  value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })}
                  placeholder="Any blockers, dependencies, or key milestones…"
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all resize-none"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="flex-1 px-4 py-3 bg-zinc-100 text-zinc-900 rounded-xl text-sm font-bold hover:bg-zinc-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 px-4 py-3 bg-zinc-900 text-white rounded-xl text-sm font-bold hover:bg-zinc-800 transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Saving…' : editingId ? 'Update Stage' : 'Start Onboarding'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
