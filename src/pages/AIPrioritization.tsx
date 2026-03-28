import { useEffect, useState } from 'react';

export default function AIPrioritization() {
  const [data, setData] = useState<any>({ aiEnabled: false, items: [] });
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const res = await fetch('/api/ai/prioritization');
    const payload = await res.json();
    setData(payload || { aiEnabled: false, items: [] });
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6 pb-12">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">AI Customer Prioritization</h1>
          <p className="text-zinc-500 mt-1">Ranked accounts based on notes, interaction logs, health and NPS signals.</p>
        </div>
        <button onClick={load} className="px-4 py-2 bg-white border border-zinc-200 rounded-lg">Refresh</button>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <p className="text-sm text-zinc-600">
          Status: <span className="font-semibold text-zinc-900">{data.aiEnabled ? `AI Active (${data.provider})` : 'AI Not Active (heuristic mode)'}</span>
        </p>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-zinc-50 text-zinc-500 uppercase text-xs tracking-wider">
                <th className="px-4 py-3 font-semibold">Account</th>
                <th className="px-4 py-3 font-semibold">Health</th>
                <th className="px-4 py-3 font-semibold">NPS</th>
                <th className="px-4 py-3 font-semibold">Renewal In</th>
                <th className="px-4 py-3 font-semibold">Priority Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {!loading && (data.items || []).length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-zinc-500">No accounts found for prioritization.</td></tr>
              )}
              {(data.items || []).map((item: any) => (
                <tr key={item.accountId}>
                  <td className="px-4 py-3 font-medium text-zinc-900">{item.accountName}</td>
                  <td className="px-4 py-3">{item.health}</td>
                  <td className="px-4 py-3">{item.nps ?? '—'}</td>
                  <td className="px-4 py-3">{item.renewalInDays ?? '—'} days</td>
                  <td className="px-4 py-3 text-zinc-700">{item.priorityReason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
