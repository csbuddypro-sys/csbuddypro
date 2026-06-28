import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

export default function ArchivedAccounts() {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = () => {
    setLoading(true);
    fetch('/api/accounts?archived=true')
      .then(async (res) => {
        const data = await res.json().catch(() => []);
        if (!res.ok) throw new Error(data?.error || 'Failed to load archived accounts');
        setAccounts(Array.isArray(data) ? data : []);
      })
      .catch((err) => setError(err?.message || 'Failed to load archived accounts'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const restoreAccount = async (accountId: string) => {
    const res = await fetch(`/api/accounts/${accountId}/restore`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to restore account');
    load();
  };

  return (
    <div className="space-y-4 pb-10">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Accounts</p>
        <h1 className="text-3xl font-bold text-brand-ink">Archived Accounts</h1>
        <p className="text-zinc-500">Archived customer records are hidden from active lists but retained for audits, exports, and history.</p>
      </div>
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-zinc-600">
            <tr>
              <th className="px-4 py-3 text-left font-semibold">Account</th>
              <th className="px-4 py-3 text-left font-semibold">ARR</th>
              <th className="px-4 py-3 text-left font-semibold">Archived On</th>
              <th className="px-4 py-3 text-left font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {loading && <tr><td className="px-4 py-4 text-zinc-500" colSpan={4}>Loading archived accounts…</td></tr>}
            {!loading && accounts.length === 0 && <tr><td className="px-4 py-4 text-zinc-500" colSpan={4}>No archived accounts found.</td></tr>}
            {accounts.map((account) => (
              <tr key={account.id}>
                <td className="px-4 py-3 font-medium text-zinc-900">{account.name}</td>
                <td className="px-4 py-3">{Number(account.arr || 0).toLocaleString()}</td>
                <td className="px-4 py-3">{account.closedAt ? new Date(account.closedAt).toLocaleDateString() : '—'}</td>
                <td className="px-4 py-3">
                  <div className="flex gap-3">
                    <Link className="text-primary underline" to={`/accounts/${account.id}`}>View record</Link>
                    <button onClick={() => restoreAccount(account.id)} className="text-emerald-700 underline">Restore</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
