import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, Users, DollarSign } from 'lucide-react';

interface Account {
  id: string;
  name: string;
  status: string;
  tier: string;
  health: number;
  arr: number;
  csmName?: string;
  renewalDate?: string;
  churnRisk?: boolean;
}

const PIPELINE_STAGES = [
  { key: 'Kickoff Pending',                  color: 'bg-zinc-100',    label: 'Kickoff Pending' },
  { key: 'Onboarding in Progress',           color: 'bg-blue-100',    label: 'Onboarding' },
  { key: 'Kickoff Done',                     color: 'bg-indigo-100',  label: 'Kickoff Done' },
  { key: 'Go-Live Pending',                  color: 'bg-violet-100',  label: 'Go-Live Pending' },
  { key: 'Live',                             color: 'bg-emerald-100', label: 'Live' },
  { key: 'Upsell / Cross-sell Opportunity',  color: 'bg-amber-100',   label: 'Upsell / X-Sell' },
  { key: 'Account Transition in Progress',   color: 'bg-orange-100',  label: 'Transition' },
  { key: 'At Risk',                          color: 'bg-rose-100',    label: 'At Risk' },
  { key: 'Churned',                          color: 'bg-zinc-200',    label: 'Churned' },
];

const HEALTH_COLOR = (h: number) =>
  h >= 70 ? 'bg-emerald-500' : h >= 40 ? 'bg-amber-500' : 'bg-rose-500';

export default function Pipeline() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragging, setDragging] = useState<string | null>(null);
  const navigate = useNavigate();

  const fetchAccounts = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/accounts');
      const data = await res.json();
      if (Array.isArray(data)) setAccounts(data);
    } catch (err) {
      console.error('Error fetching accounts', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAccounts(); }, []);

  const grouped = useMemo(() => {
    const map: Record<string, Account[]> = {};
    PIPELINE_STAGES.forEach(s => { map[s.key] = []; });
    accounts.forEach(acc => {
      if (map[acc.status]) {
        map[acc.status].push(acc);
      } else {
        // Put unknown statuses in the closest column or skip
        if (!map['Live']) map['Live'] = [];
        map['Live'].push(acc);
      }
    });
    return map;
  }, [accounts]);

  const handleDragStart = (accountId: string) => {
    setDragging(accountId);
  };

  const handleDrop = async (targetStatus: string) => {
    if (!dragging) return;
    const account = accounts.find(a => a.id === dragging);
    if (!account || account.status === targetStatus) {
      setDragging(null);
      return;
    }

    // Optimistic update
    setAccounts(prev =>
      prev.map(a => a.id === dragging ? { ...a, status: targetStatus } : a)
    );
    setDragging(null);

    try {
      await fetch(`/api/accounts/${dragging}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: targetStatus }),
      });
    } catch (err) {
      console.error('Error updating status', err);
      fetchAccounts(); // revert on failure
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-zinc-400">
        <RefreshCw className="w-6 h-6 animate-spin mr-2" />
        Loading pipeline…
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Account Pipeline</h1>
          <p className="text-zinc-500 mt-1">
            Drag accounts across stages to update their lifecycle status
          </p>
        </div>
        <button
          onClick={fetchAccounts}
          className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      {/* Summary bar */}
      <div className="flex gap-6 flex-wrap">
        {PIPELINE_STAGES.map(stage => {
          const count = grouped[stage.key]?.length ?? 0;
          const arr = grouped[stage.key]?.reduce((sum, a) => sum + Number(a.arr || 0), 0) ?? 0;
          if (count === 0) return null;
          return (
            <div key={stage.key} className="flex items-center gap-2 text-sm text-zinc-600">
              <span className={`w-2 h-2 rounded-full ${stage.color.replace('bg-', 'bg-').replace('-100', '-400')}`} />
              <span className="font-medium">{stage.label}</span>
              <span className="text-zinc-400">{count} · ${(arr / 1000).toFixed(1)}k</span>
            </div>
          );
        })}
      </div>

      {/* Kanban board */}
      <div className="flex gap-4 overflow-x-auto pb-4">
        {PIPELINE_STAGES.map(stage => (
          <div
            key={stage.key}
            className="flex-shrink-0 w-64"
            onDragOver={e => e.preventDefault()}
            onDrop={() => handleDrop(stage.key)}
          >
            {/* Column header */}
            <div className={`${stage.color} rounded-xl px-4 py-3 mb-3`}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-zinc-800">
                  {stage.label}
                </span>
                <span className="text-xs font-medium text-zinc-500 bg-white/60 px-2 py-0.5 rounded-full">
                  {grouped[stage.key]?.length ?? 0}
                </span>
              </div>
              <div className="flex items-center gap-1 mt-1 text-xs text-zinc-500">
                <DollarSign className="w-3 h-3" />
                ${((grouped[stage.key]?.reduce((s, a) => s + Number(a.arr || 0), 0) ?? 0) / 1000).toFixed(1)}k ARR
              </div>
            </div>

            {/* Cards */}
            <div className="space-y-2 min-h-[100px]">
              {(grouped[stage.key] ?? []).map(account => (
                <div
                  key={account.id}
                  draggable
                  onDragStart={() => handleDragStart(account.id)}
                  onClick={() => navigate(`/accounts/${account.id}`)}
                  className={`bg-white rounded-xl border border-zinc-200 p-4 shadow-sm cursor-pointer hover:shadow-md transition-all select-none ${
                    dragging === account.id ? 'opacity-50 scale-95' : ''
                  }`}
                >
                  {/* Account name */}
                  <p className="font-semibold text-zinc-900 text-sm truncate">
                    {account.name}
                  </p>

                  {/* Tier + CSM */}
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      {account.tier}
                    </span>
                    {account.csmName && (
                      <div className="flex items-center gap-1 text-[10px] text-zinc-400">
                        <Users className="w-3 h-3" />
                        {account.csmName}
                      </div>
                    )}
                  </div>

                  {/* Health bar */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] text-zinc-400">Health</span>
                      <span className={`text-[10px] font-bold ${
                        account.health >= 70 ? 'text-emerald-600'
                          : account.health >= 40 ? 'text-amber-600'
                          : 'text-rose-600'
                      }`}>{account.health}</span>
                    </div>
                    <div className="w-full bg-zinc-100 rounded-full h-1">
                      <div
                        className={`h-1 rounded-full ${HEALTH_COLOR(account.health)}`}
                        style={{ width: `${account.health}%` }}
                      />
                    </div>
                  </div>

                  {/* ARR */}
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-[10px] text-zinc-400">ARR</span>
                    <span className="text-xs font-bold text-zinc-700">
                      ${Number(account.arr || 0).toLocaleString()}
                    </span>
                  </div>

                  {/* Churn risk badge */}
                  {account.churnRisk && (
                    <div className="mt-2">
                      <span className="text-[10px] font-bold bg-rose-100 text-rose-600 px-2 py-0.5 rounded-full">
                        ⚠ Churn Risk
                      </span>
                    </div>
                  )}
                </div>
              ))}

              {/* Empty drop target */}
              {(grouped[stage.key] ?? []).length === 0 && (
                <div className="border-2 border-dashed border-zinc-200 rounded-xl h-20 flex items-center justify-center text-xs text-zinc-300">
                  Drop here
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
