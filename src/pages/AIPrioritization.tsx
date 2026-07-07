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

  const items = data.items || [];
  const selectedItem = items.find((item: any) => item.accountId === selectedAccountId) || items[0];
  const highRiskAccounts = items.filter((item: any) => Number(item.churnProbability || 0) >= 60).length;
  const expansionOpportunities = items.filter((item: any) => Number(item.upsellProbability || 0) >= 50 || Number(item.crossSellProbability || 0) >= 50).length;
  const upcomingRenewalsAtRisk = items.filter((item: any) => Number(item.renewalInDays || 9999) <= 90 && Number(item.churnProbability || 0) >= 40).length;

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">AI Insights</h1>
          <p className="text-zinc-500 mt-1 max-w-3xl">AI analyzes customer health, usage, and engagement data to predict churn risk, expansion opportunities, and recommended actions.</p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <button onClick={load} disabled={loading} className="px-4 py-2 bg-white border border-zinc-200 rounded-lg hover:bg-zinc-50 disabled:opacity-50">{loading ? 'Refreshing...' : 'Refresh'}</button>
        </div>
      </div>


      <div className="grid gap-4 md:grid-cols-3">
        {[
          { label: 'High Risk Accounts', value: highRiskAccounts, help: 'Accounts with elevated churn probability based on engagement, health, and activity.' },
          { label: 'Expansion Opportunities', value: expansionOpportunities, help: 'Accounts likely to expand revenue through additional modules or usage.' },
          { label: 'Upcoming Renewals at Risk', value: upcomingRenewalsAtRisk, help: 'Renewals due soon where churn probability needs immediate attention.' },
        ].map((card) => (
          <div key={card.label} title={card.help} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-semibold text-zinc-500">{card.label}</p>
            <p className="mt-2 text-3xl font-black text-zinc-900">{card.value}</p>
            <p className="mt-1 text-xs text-zinc-500">{card.help}</p>
          </div>
        ))}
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
            <p className="text-sm font-semibold text-zinc-800">Recommended Actions</p>
            <ul className="list-disc ml-6 text-sm text-zinc-700 mt-1 space-y-1">
              {(selectedItem.pendingTasks || []).slice(0, 5).map((task: string, idx: number) => <li key={idx}>{task}</li>)}
              {(selectedItem.nextActionItems || []).slice(0, 3).map((task: string, idx: number) => <li key={`ai-${idx}`}>{task}</li>)}
            </ul>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {['Schedule review', 'Trigger playbook', 'Assign owner'].map((action) => <button key={action} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">{action}</button>)}
          </div>
          <div className="rounded-xl bg-zinc-50 p-4">
            <p className="text-sm font-semibold text-zinc-800">Why This Prediction</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-zinc-600">
              <li>{Number(selectedItem.health || 0) < 60 ? 'Low health score' : 'Health score is being monitored'}</li>
              <li>{selectedItem.latestInteraction ? 'Recent interaction available for context' : 'No recent interaction'}</li>
              <li>{(selectedItem.pendingTasks || []).length ? 'Pending tasks require follow-up' : 'No pending tasks detected'}</li>
            </ul>
          </div>
        </div>
      )}

      <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
        <div className="space-y-3 p-3 md:hidden">
          {!loading && (data.items || []).length === 0 && <div className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500">No accounts found for predictions.</div>}
          {(data.items || []).map((item: any) => (
            <article key={item.accountId} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <h3 className="min-w-0 text-base font-semibold text-zinc-900">{item.accountName}</h3>
                <button type="button" onClick={() => setSelectedAccountId(item.accountId)} className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white hover:bg-primary/90">View actions</button>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Health</dt><dd className="mt-1 text-zinc-800">{item.health}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Renewal In</dt><dd className="mt-1 text-zinc-800">{item.renewalInDays ?? '—'} days</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Churn %</dt><dd className="mt-1 font-semibold text-rose-700">{item.churnProbability ?? '—'}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Upsell %</dt><dd className="mt-1 font-semibold text-emerald-700">{item.upsellProbability ?? '—'}</dd></div>
              </dl>
              <p className="mt-3 text-sm text-zinc-600">{item.predictionReason}</p>
            </article>
          ))}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-zinc-50 text-zinc-500 uppercase text-xs tracking-wider">
                <th className="px-4 py-3 font-semibold">Account</th>
                <th className="px-4 py-3 font-semibold">Health</th>
                <th className="px-4 py-3 font-semibold">NPS</th>
                <th className="px-4 py-3 font-semibold" title="Probability that the customer may churn based on engagement, health, and activity.">Churn %</th>
                <th className="px-4 py-3 font-semibold" title="Likelihood of expanding revenue through additional modules or usage.">Upsell %</th>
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
