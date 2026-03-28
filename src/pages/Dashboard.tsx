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
  Activity
} from 'lucide-react';
import MetricCard from '../components/dashboard/MetricCard';
import ChurnChart from '../components/dashboard/ChurnChart';
import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from 'recharts';

const capabilityGaps = [
  {
    title: 'Automated Success Playbooks',
    priority: 'High',
    impact: 'Standardize onboarding, adoption nudges, and risk recovery workflows.',
  },
  {
    title: 'Customer Success Plans & Milestones',
    priority: 'High',
    impact: 'Track customer goals, owners, and due dates in one shared plan.',
  },
  {
    title: 'Renewal & Expansion Forecasting',
    priority: 'High',
    impact: 'Predict renewals, expansion probability, and contract risk earlier.',
  },
  {
    title: 'Voice of Customer (NPS/CSAT/CES)',
    priority: 'Medium',
    impact: 'Centralize sentiment trends and connect feedback with account health.',
  },
  {
    title: 'Executive Stakeholder Mapping',
    priority: 'Medium',
    impact: 'Visualize champions, decision makers, and coverage gaps per account.',
  },
  {
    title: 'Product Usage Alerting',
    priority: 'Medium',
    impact: 'Trigger alerts for drops in adoption, feature inactivity, or no logins.',
  },
  {
    title: 'Email Integration (Gmail / Outlook)',
    priority: 'High',
    impact: 'Auto-log customer emails as interactions and enable outbound email from the workspace.',
  },
  {
    title: 'NPS / CSAT Survey Tracking',
    priority: 'High',
    impact: 'Capture real survey responses and feed sentiment directly into health scoring.',
  },
  {
    title: 'Dynamic Segments & Saved Filters',
    priority: 'Medium',
    impact: 'Create reusable account cohorts such as high ARR + low health + near-term renewals.',
  },
  {
    title: 'CSM Capacity Planner',
    priority: 'Medium',
    impact: 'Track account load versus CSM capacity limits to rebalance portfolios.',
  },
  {
    title: 'Global Search & Collaboration Notes',
    priority: 'Medium',
    impact: 'Search accounts/contacts/interactions fast and collaborate via internal comments.',
  },
];

export default function Dashboard() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<any>(null);
  const navigate = useNavigate();

  useEffect(() => {
    fetch('/api/stats')
      .then(res => res.json())
      .then(data => {
        setStats(data);
        setLoading(false);
      })
      .catch(err => {
        console.error('Error fetching stats:', err);
        setLoading(false);
      });
  }, []);

  if (loading || !stats) {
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
          <h1 className="text-3xl font-bold text-zinc-900">CS Overview</h1>
          <p className="text-zinc-500 mt-1">Real-time performance metrics for your accounts</p>
        </div>
        <div className="flex gap-3">
<button
  onClick={() => {
    if (!stats) return;
    const rows = [
      { Metric: 'Total Accounts',  Value: stats.totalAccounts },
      { Metric: 'Total ARR',       Value: stats.totalArr },
      { Metric: 'Avg Health',      Value: stats.avgHealth },
      { Metric: 'At-Risk Accounts', Value: stats.atRisk?.length ?? 0 },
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
          value={stats.totalAccounts.toString()} 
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
          title="Avg Health" 
          value={stats.avgHealth} 
          change="+0%" 
          trend="up" 
          icon={Heart} 
          color="rose"
        />
        <MetricCard
  title="NRR"
  value={stats.nrr ?? 100}
  change="+0%"
  trend="up"
  icon={Activity}
  color="primary"
/>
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
          <ChurnChart data={stats.churnTrend || []} />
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
        <div className="overflow-x-auto">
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
                  <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${
                    notification.severity === 'critical'
                      ? 'bg-rose-100 text-rose-700'
                      : notification.severity === 'warning'
                        ? 'bg-secondary/15 text-secondary'
                        : 'bg-primary/10 text-primary'
                  }`}>
                    {notification.severity}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-zinc-100 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-zinc-900">Customer Success Capability Backlog</h2>
            <p className="text-sm text-zinc-500 mt-1">
              Suggested missing modules to make CSBuddyPro a complete customer success platform.
            </p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-secondary/15 text-secondary">
            Brainstormed
          </span>
        </div>
        <div className="divide-y divide-zinc-100">
          {capabilityGaps.map((item) => (
            <div key={item.title} className="p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h3 className="font-semibold text-zinc-900">{item.title}</h3>
                <p className="text-sm text-zinc-600 mt-1">{item.impact}</p>
              </div>
              <span
                className={`inline-flex self-start px-3 py-1 text-xs font-semibold rounded-full ${
                  item.priority === 'High'
                    ? 'bg-secondary/15 text-secondary'
                    : 'bg-primary/10 text-primary'
                }`}
              >
                {item.priority} Priority
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
