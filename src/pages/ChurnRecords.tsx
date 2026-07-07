import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { Download, Search, TrendingDown } from 'lucide-react';
import { exportToCSV } from '../lib/csv';

interface ChurnAccount {
  accountId: string;
  accountName: string;
  csmName?: string;
  churnDate?: string;
  arr?: string;
  offboardingCompleted: boolean;
}

export default function ChurnRecords() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<ChurnAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currencyCode, setCurrencyCode] = useState('USD');

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/churn');
        const data = await res.json();
        if (res.ok && Array.isArray(data)) setRows(data);
        const currency = await fetch('/api/settings').then(r => r.json()).catch(() => ({}));
        setCurrencyCode((currency?.currencyCode || 'USD').toUpperCase());
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filtered = useMemo(() => rows.filter((r) => {
    const t = search.toLowerCase();
    return `${r.accountName || ''} ${r.csmName || ''}`.toLowerCase().includes(t);
  }), [rows, search]);

  const totalArrLost = rows.reduce((s, r) => s + Number(r.arr || 0), 0);

  const formatMoney = (value: number) => {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: currencyCode, maximumFractionDigits: 0 }).format(Number(value || 0));
    } catch {
      return `$${Number(value || 0).toLocaleString()}`;
    }
  };

  const exportCsv = () => exportToCSV(filtered.map((r) => ({
    account: r.accountName,
    csm: r.csmName || '',
    churnDate: r.churnDate ? format(new Date(r.churnDate), 'yyyy-MM-dd') : '',
    arrLost: Number(r.arr || 0),
    offboardingCompleted: r.offboardingCompleted ? 'yes' : 'no',
  })), `churn_${format(new Date(), 'yyyy-MM-dd')}`);

  if (loading) return <div className="p-8">Loading churn accounts…</div>;

  return (
    <div className="space-y-6 pb-12">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Churn Lifecycle</h1>
          <p className="text-zinc-500 mt-1">Start offboarding for churned accounts. Closing is blocked until offboarding is complete.</p>
        </div>
        <button onClick={exportCsv} className="px-4 py-2 border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 inline-flex items-center gap-2">
          <Download className="w-4 h-4" /> Export CSV
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 p-5 flex items-center gap-3">
        <TrendingDown className="w-4 h-4 text-rose-600" />
        <span className="text-sm text-zinc-500">ARR at churn:</span>
        <span className="text-xl font-semibold text-zinc-900">{formatMoney(totalArrLost)}</span>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search account or CSM" className="w-full pl-10 pr-4 py-2.5 bg-white border border-zinc-200 rounded-xl text-sm" />
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 overflow-hidden">
        <div className="space-y-3 p-3 md:hidden">
          {filtered.length === 0 && <div className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500">No churn records found.</div>}
          {filtered.map((r) => (
            <article key={r.accountId} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <h3 className="min-w-0 text-base font-semibold text-zinc-900">{r.accountName}</h3>
                <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-1 text-xs font-semibold text-zinc-700">{r.offboardingCompleted ? 'Completed' : 'Pending'}</span>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">CSM</dt><dd className="mt-1 text-zinc-800">{r.csmName || '—'}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Churn Date</dt><dd className="mt-1 text-zinc-800">{r.churnDate ? format(new Date(r.churnDate), 'dd MMM yyyy') : '—'}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">ARR Lost</dt><dd className="mt-1 font-semibold text-zinc-900">{formatMoney(Number(r.arr || 0))}</dd></div>
              </dl>
              {!r.offboardingCompleted ? (
                <button className="mt-4 w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90" onClick={() => navigate(`/offboarding/${r.accountId}`)}>Start Offboarding</button>
              ) : (
                <p className="mt-4 rounded-lg bg-zinc-50 px-3 py-2 text-center text-xs text-zinc-500">Closed after offboarding</p>
              )}
            </article>
          ))}
        </div>
        <div className="hidden md:block">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 border-b border-zinc-100">
            <tr>
              <th className="text-left px-5 py-3">Account</th>
              <th className="text-left px-5 py-3">CSM</th>
              <th className="text-left px-5 py-3">Churn Date</th>
              <th className="text-left px-5 py-3">ARR Lost</th>
              <th className="text-left px-5 py-3">Offboarding</th>
              <th className="text-left px-5 py-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.accountId} className="border-b border-zinc-100 last:border-b-0">
                <td className="px-5 py-3 font-medium">{r.accountName}</td>
                <td className="px-5 py-3">{r.csmName || '—'}</td>
                <td className="px-5 py-3">{r.churnDate ? format(new Date(r.churnDate), 'dd MMM yyyy') : '—'}</td>
                <td className="px-5 py-3">{formatMoney(Number(r.arr || 0))}</td>
                <td className="px-5 py-3">{r.offboardingCompleted ? 'Completed' : 'Pending'}</td>
                <td className="px-5 py-3">
                  {!r.offboardingCompleted ? (
                    <button className="px-3 py-1.5 rounded-lg border border-primary/40 text-primary text-xs font-semibold hover:bg-primary/5" onClick={() => navigate(`/offboarding/${r.accountId}`)}>
                      Start Offboarding
                    </button>
                  ) : (
                    <span className="text-zinc-400 text-xs">Closed after offboarding</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
