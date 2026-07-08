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
        <div className="space-y-3 p-3 md:hidden">
          {loading && <div className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500">Loading archived accounts…</div>}
          {!loading && accounts.length === 0 && <div className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500">No archived accounts found.</div>}
          {!loading && accounts.map((account) => (
            <article key={account.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <h3 className="text-base font-semibold text-zinc-900">{account.name}</h3>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">ARR</dt><dd className="mt-1 text-zinc-800">{Number(account.arr || 0).toLocaleString()}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Archived</dt><dd className="mt-1 text-zinc-800">{account.closedAt ? new Date(account.closedAt).toLocaleDateString() : '—'}</dd></div>
              </dl>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Link className="rounded-lg bg-primary px-3 py-2 text-center text-sm font-semibold text-white" to={`/accounts/${account.id}`}>View record</Link>
                <button onClick={() => restoreAccount(account.id)} className="rounded-lg border border-emerald-200 px-3 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50">Restore</button>
              </div>
            </article>
          ))}
        </div>
        <div className="hidden md:block">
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
    </div>
  );
}
