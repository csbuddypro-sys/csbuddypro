import { useEffect, useState } from 'react';

export default function AIPrioritization() {
  const [data, setData] = useState<any>({ aiEnabled: false, items: [] });
  const [loading, setLoading] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/ai/prioritization?t=${Date.now()}`, { cache: 'no-store' });
      const payload = await res.json();
      setData(payload || { aiEnabled: false, items: [] });
    } catch (err) {
      console.error('Failed to refresh AI prioritization', err);
      setData({ aiEnabled: false, items: [] });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!selectedAccountId && (data.items || []).length > 0) {
      setSelectedAccountId(data.items[0].accountId);
    }
  }, [data.items, selectedAccountId]);

  const selectedItem = (data.items || []).find((item: any) => item.accountId === selectedAccountId) || (data.items || [])[0];

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">AI Revenue & Churn Predictions</h1>
          <p className="text-zinc-500 mt-1">Predicted churn, upsell and cross-sell probability using call logs, notes, health, renewal timeline and NPS.</p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <button onClick={load} disabled={loading} className="px-4 py-2 bg-white border border-zinc-200 rounded-lg hover:bg-zinc-50 disabled:opacity-50">{loading ? 'Refreshing...' : 'Refresh'}</button>
        </div>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <p className="text-sm text-zinc-600">
          Status: <span className="font-semibold text-zinc-900">{data.aiEnabled ? `AI Active (${data.provider})` : 'AI Not Active (heuristic mode)'}</span>
        </p>
        <div className="mt-3">
          <label className="text-xs font-bold text-zinc-500 uppercase tracking-wide">Focus Account</label>
          <select
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
            className="mt-1 w-full md:w-96 px-3 py-2 border border-zinc-200 rounded-lg text-sm"
          >
            {(data.items || []).map((item: any) => <option key={item.accountId} value={item.accountId}>{item.accountName}</option>)}
          </select>
        </div>
      </div>

      {selectedItem && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
          <h2 className="text-lg font-semibold text-zinc-900">{selectedItem.accountName} — AI Focus Brief</h2>
          <p className="text-sm text-zinc-700">{selectedItem.accountSummary || selectedItem.predictionReason}</p>
          <p className="text-sm text-zinc-600"><strong>Latest interaction:</strong> {selectedItem.latestInteraction || 'No interactions logged'}</p>
          <div>
            <p className="text-sm font-semibold text-zinc-800">Pending actions</p>
            <ul className="list-disc ml-6 text-sm text-zinc-700 mt-1 space-y-1">
              {(selectedItem.pendingTasks || []).slice(0, 5).map((task: string, idx: number) => <li key={idx}>{task}</li>)}
              {(selectedItem.nextActionItems || []).slice(0, 3).map((task: string, idx: number) => <li key={`ai-${idx}`}>{task}</li>)}
            </ul>
          </div>
        </div>
      )}

      <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-zinc-50 text-zinc-500 uppercase text-xs tracking-wider">
                <th className="px-4 py-3 font-semibold">Account</th>
                <th className="px-4 py-3 font-semibold">Health</th>
                <th className="px-4 py-3 font-semibold">NPS</th>
                <th className="px-4 py-3 font-semibold">Churn %</th>
                <th className="px-4 py-3 font-semibold">Upsell %</th>
                <th className="px-4 py-3 font-semibold">Cross-sell %</th>
                <th className="px-4 py-3 font-semibold">Renewal In</th>
                <th className="px-4 py-3 font-semibold">Prediction Reason</th>
                <th className="px-4 py-3 font-semibold">Next Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {!loading && (data.items || []).length === 0 && (
                <tr><td colSpan={9} className="px-4 py-8 text-center text-zinc-500">No accounts found for predictions.</td></tr>
              )}
              {(data.items || []).map((item: any) => (
                <tr key={item.accountId}>
                  <td className="px-4 py-3 font-medium text-zinc-900">{item.accountName}</td>
                  <td className="px-4 py-3">{item.health}</td>
                  <td className="px-4 py-3">{item.nps ?? '—'}</td>
                  <td className="px-4 py-3 text-rose-700 font-semibold">{item.churnProbability ?? '—'}</td>
                  <td className="px-4 py-3 text-emerald-700 font-semibold">{item.upsellProbability ?? '—'}</td>
                  <td className="px-4 py-3 text-blue-700 font-semibold">{item.crossSellProbability ?? '—'}</td>
                  <td className="px-4 py-3">{item.renewalInDays ?? '—'} days</td>
                  <td className="px-4 py-3 text-zinc-700">{item.predictionReason}</td>
                  <td className="px-4 py-3 text-zinc-700">
                    <ul className="list-disc ml-4 space-y-1">
                      {(item.nextActionItems || []).slice(0, 3).map((a: string, i: number) => <li key={i}>{a}</li>)}
                    </ul>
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
