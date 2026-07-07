import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Users, 
  DollarSign, 
  TrendingDown, 
  AlertTriangle, 
  Calendar,
  Heart,
  Bell,
  ListTodo,
  Activity,
  X,
  ClipboardList,
  Trophy
} from 'lucide-react';
import MetricCard from '../components/dashboard/MetricCard';
import ChurnChart from '../components/dashboard/ChurnChart';
import BrandLogo from '../components/BrandLogo';
import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from 'recharts';

const capabilityModules = [
  {
    title: 'Automated Success Playbooks',
    impact: 'Standardize onboarding and risk recovery workflows.',
    actionLabel: 'Configure playbooks',
    route: '/settings/playbooks',
  },
  {
    title: 'Customer Success Plans & Milestones',
    impact: 'Track customer goals, owners, and due dates in one shared plan.',
    actionLabel: 'Open goals workspace',
    route: '/goals',
  },
  {
    title: 'Renewal & Expansion Forecasting',
    impact: 'Predict renewals, expansion probability, and contract risk earlier.',
    actionLabel: 'Open pipeline',
    route: '/pipeline',
  },
  {
    title: 'Voice of Customer (NPS/CSAT/CES)',
    impact: 'Centralize sentiment trends and connect feedback with account health.',
    actionLabel: 'Open feedback form',
    route: '/forms/customer-feedback',
  },
  {
    title: 'Executive Stakeholder Mapping',
    impact: 'Visualize champions, decision makers, and coverage gaps per account.',
    actionLabel: 'Open contacts',
    route: '/contacts',
  },
  {
    title: 'Product Usage Alerting',
    impact: 'Trigger alerts for drops in adoption, feature inactivity, or no logins.',
    actionLabel: 'View notifications',
    route: '/tasks',
  },
  {
    title: 'NPS / CSAT Survey Tracking',
    impact: 'Capture real survey responses and feed sentiment directly into health scoring.',
    actionLabel: 'Open feedback form',
    route: '/forms/customer-feedback',
  },
  {
    title: 'Dynamic Segments & Saved Filters',
    impact: 'Create reusable account cohorts such as high ARR + low health + near-term renewals.',
    actionLabel: 'Open accounts',
    route: '/accounts',
  },
];

export default function Dashboard() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<any>(null);
  const [dashboardCounts, setDashboardCounts] = useState<any>(null);
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const navigate = useNavigate();

  const loadStats = async () => {
    try {
      const [statsRes, dashboardRes, leaderboardRes] = await Promise.all([
        fetch('/api/stats'),
        fetch('/api/dashboard'),
        fetch('/api/leaderboard?period=monthly'),
      ]);
      const statsData = await statsRes.json();
      const dashboardData = await dashboardRes.json();
      const leaderboardData = await leaderboardRes.json().catch(() => []);
      setStats(statsData);
      setDashboardCounts(dashboardData);
      setLeaderboard(Array.isArray(leaderboardData) ? leaderboardData.slice(0, 3) : []);
    } catch (err) {
      console.error('Error fetching stats:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStats();
  }, []);

  const dismissNotification = async (notificationId: string) => {
    try {
      const res = await fetch(`/api/notifications/${notificationId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete notification');
      await loadStats();
    } catch (err) {
      console.error('Error deleting notification:', err);
    }
  };

  if (loading || !stats || !dashboardCounts) {
    return (
      <div className="animate-pulse space-y-8">
        <div className="h-8 w-48 bg-zinc-200 rounded" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map(i => <div key={i} className="h-32 bg-zinc-100 rounded-2xl" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-[400px] bg-zinc-100 rounded-2xl" />
          <div className="h-[400px] bg-zinc-100 rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      <div className="flex items-center justify-between">
        <div>
          <BrandLogo className="mb-3 h-10 w-auto object-contain" showPowered />
          <h1 className="text-3xl font-bold text-zinc-900">CS Overview</h1>
          <p className="text-zinc-500 mt-1">Real-time performance metrics for your accounts</p>
        </div>
        <div className="flex gap-3">
<button
  onClick={() => {
    if (!stats) return;
    const rows = [
      { Metric: 'Total Accounts',  Value: dashboardCounts.totalAccounts },
      { Metric: 'Active Accounts', Value: dashboardCounts.activeAccounts },
      { Metric: 'Onboarding Accounts', Value: dashboardCounts.onboardingAccounts },
      { Metric: 'Churned Accounts', Value: dashboardCounts.churnedAccounts },
      { Metric: 'At-Risk Accounts', Value: dashboardCounts.atRiskAccounts },
    ];
    const csv = [
      Object.keys(rows[0]).join(','),
      ...rows.map(r => Object.values(r).join(','))
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `cs-report-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }}
  className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors"
>
  <Calendar className="w-4 h-4" />
  Export Report
</button>

        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricCard 
          title="Total Accounts" 
          value={String(dashboardCounts.totalAccounts)} 
          change="+0%" 
          trend="up" 
          icon={Users} 
          color="blue"
        />
        <MetricCard 
          title="ARR Managed" 
          value={stats.totalArr} 
          change="+0%" 
          trend="up" 
          icon={DollarSign} 
          color="primary"
        />
        <MetricCard 
          title="Active Accounts" 
          value={String(dashboardCounts.activeAccounts)} 
          change="+0%" 
          trend="up" 
          icon={Heart} 
          color="rose"
        />
        <MetricCard
          title="Onboarding Accounts"
          value={String(dashboardCounts.onboardingAccounts ?? 0)}
          change="+0%"
          trend="up"
          icon={ClipboardList}
          color="blue"
        />
        <MetricCard
  title="Churned Accounts"
  value={String(dashboardCounts.churnedAccounts)}
  change="+0%"
  trend="up"
  icon={Activity}
  color="primary"
/>
        <MetricCard 
          title="Open Tickets" 
          value={String(stats.ticketMetrics?.open ?? 0)} 
          change="+0%" 
          trend="up" 
          icon={Bell} 
          color="blue"
        />
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-zinc-900 flex items-center gap-2"><Trophy className="w-5 h-5 text-amber-500" /> Top Performers</h2>
          <button onClick={() => navigate('/leaderboard')} className="text-sm text-primary font-medium hover:underline">View Leaderboard</button>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {leaderboard.length === 0 && <p className="text-sm text-zinc-500 md:col-span-3">No points earned yet. Complete QBRs to start the leaderboard.</p>}
          {leaderboard.map((performer, index) => (
            <div key={performer.id} className="rounded-xl border border-zinc-100 bg-zinc-50 p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">#{index + 1}</p>
              <p className="mt-1 font-bold text-zinc-900">{performer.name}</p>
              <p className="text-2xl font-black text-primary">{performer.totalPoints ?? performer.points ?? 0} pts</p>
              <p className="text-xs text-zinc-500">QBR {performer.qbrPoints ?? 0} · Health {performer.healthPoints ?? 0} · Tickets {performer.ticketPoints ?? 0}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-bold text-zinc-900">Account Health</h2>
            <Heart className="w-5 h-5 text-zinc-400" />
          </div>
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={stats.healthData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="value"
                >
                  {stats.healthData.map((entry: any, index: number) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend verticalAlign="bottom" height={36}/>
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-bold text-zinc-900">Quarterly Churn Trend</h2>
            <TrendingDown className="w-5 h-5 text-zinc-400" />
          </div>
          <ChurnChart data={(dashboardCounts.churnTrend || []).map((x: any) => ({ quarter: x.quarter, churn: x.churned }))} />
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-zinc-100 flex items-center justify-between">
          <h2 className="text-lg font-bold text-zinc-900 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" />
            At-Risk Accounts
          </h2>
          <button
  onClick={() => navigate('/accounts?filter=at-risk')}
  className="text-sm text-primary font-medium hover:underline"
>
  View All
</button>
        </div>
        <div className="space-y-3 p-4 md:hidden">
          {stats.atRisk.map((row: any, i: number) => (
            <article key={i} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-zinc-900">{row.name}</h3>
                <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700">{row.health}% health</span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">ARR</dt><dd className="mt-1 font-semibold text-zinc-900">{row.arr}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Risk reason</dt><dd className="mt-1 text-zinc-700">{row.reason}</dd></div>
              </dl>
              <button type="button" onClick={() => navigate('/accounts?filter=at-risk')} className="mt-4 w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90">View account list</button>
            </article>
          ))}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-zinc-50 text-zinc-500 text-xs uppercase tracking-wider">
                <th className="px-6 py-4 font-semibold">Account</th>
                <th className="px-6 py-4 font-semibold">ARR</th>
                <th className="px-6 py-4 font-semibold">Health</th>
                <th className="px-6 py-4 font-semibold">Risk Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {stats.atRisk.map((row: any, i: number) => (
                <tr key={i} className="hover:bg-zinc-50 transition-colors">
                  <td className="px-6 py-4 font-medium text-zinc-900">{row.name}</td>
                  <td className="px-6 py-4 text-zinc-900 font-semibold">{row.arr}</td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <div className="w-full bg-zinc-100 rounded-full h-1.5 max-w-[60px]">
                        <div 
                          className={`h-1.5 rounded-full ${row.health < 40 ? 'bg-rose-500' : 'bg-amber-500'}`} 
                          style={{ width: `${row.health}%` }}
                        />
                      </div>
                      <span className="text-xs font-medium text-zinc-600">{row.health}%</span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span className="px-2 py-1 bg-zinc-100 text-zinc-600 rounded text-xs">
                      {row.reason}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-zinc-100 flex items-center justify-between">
            <h2 className="text-lg font-bold text-zinc-900 flex items-center gap-2">
              <ListTodo className="w-5 h-5 text-primary" />
              Auto-Generated Tasks
            </h2>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-primary/10 text-primary">
              {stats.automatedTasks?.length ?? 0}
            </span>
          </div>
          <div className="divide-y divide-zinc-100">
            {(stats.automatedTasks ?? []).length === 0 && (
              <div className="p-6 text-sm text-zinc-500">No automated tasks right now.</div>
            )}
            {(stats.automatedTasks ?? []).map((task: any) => (
              <div key={task.id} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-zinc-900">{task.title}</p>
                    <p className="text-sm text-zinc-600 mt-1">{task.accountName}</p>
                    <p className="text-xs text-zinc-500 mt-1">
                      Due {new Date(task.dueDate).toLocaleDateString()}
                    </p>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${
                    task.priority === 'High'
                      ? 'bg-secondary/15 text-secondary'
                      : 'bg-primary/10 text-primary'
                  }`}>
                    {task.priority}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-zinc-100 flex items-center justify-between">
            <h2 className="text-lg font-bold text-zinc-900 flex items-center gap-2">
              <Bell className="w-5 h-5 text-secondary" />
              Notifications
            </h2>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-secondary/15 text-secondary">
              {stats.notifications?.length ?? 0}
            </span>
          </div>
          <div className="divide-y divide-zinc-100">
            {(stats.notifications ?? []).length === 0 && (
              <div className="p-6 text-sm text-zinc-500">No notifications at the moment.</div>
            )}
            {(stats.notifications ?? []).map((notification: any) => (
              <div key={notification.id} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-zinc-900">{notification.message}</p>
                    <p className="text-sm text-zinc-600 mt-1">{notification.accountName}</p>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${
                      notification.severity === 'critical'
                        ? 'bg-rose-100 text-rose-700'
                        : notification.severity === 'warning'
                          ? 'bg-secondary/15 text-secondary'
                          : 'bg-primary/10 text-primary'
                    }`}>
                      {notification.severity}
                    </span>
                    <button
                      onClick={() => dismissNotification(notification.id)}
                      className="rounded p-1 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors"
                      aria-label="Dismiss notification"
                      title="Dismiss"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
