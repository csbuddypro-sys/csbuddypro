import { useState, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, LineChart, Line,
  PieChart as RePieChart, Pie, Cell, Legend,
} from 'recharts';
import {
  Users, DollarSign, TrendingUp, Activity, Heart,
  AlertTriangle, ArrowUpRight, Settings, Layout,
  Calendar, TrendingDown, Clock, Zap, ShieldCheck,
  KeyRound, Database, FileText, Bot, UsersRound, Workflow, BookOpen, Lock, Trophy,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import MetricCard from '../components/dashboard/MetricCard';

export default function AdminDashboard() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats]     = useState<any>(null);

  useEffect(() => {
    fetch('/api/admin/stats')
      .then(r => r.json())
      .then(d => { setStats(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  if (loading || !stats) {
    return (
      <div className="animate-pulse space-y-8">
        <div className="h-8 w-48 bg-zinc-200 rounded" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
          {[1,2,3,4,5,6,7,8].map(i => <div key={i} className="h-32 bg-zinc-100 rounded-2xl" />)}
        </div>
      </div>
    );
  }

  const retentionColor = (val: number, good = 95, warn = 80) =>
    val >= good ? 'text-emerald-600' : val >= warn ? 'text-amber-500' : 'text-rose-500';

  const dayColor = (val: number | null, good = 30, warn = 60) => {
    if (val === null) return 'text-zinc-400';
    return val <= good ? 'text-emerald-600' : val <= warn ? 'text-amber-500' : 'text-rose-500';
  };

  const adminSections = [
    {
      title: 'User & Security',
      description: 'Control access, roles, and audit readiness.',
      items: [
        { label: 'User Management', path: '/admin/users', icon: Users },
        { label: 'Roles & Permissions', path: '#roles-permissions', icon: Lock },
        { label: 'Audit Logs', path: '#audit-logs', icon: ShieldCheck },
        { label: 'Leaderboard Analytics', path: '/leaderboard', icon: Trophy },
      ],
    },
    {
      title: 'Customer Success Configuration',
      description: 'Configure lifecycle, health score, and workflow behavior.',
      items: [
        { label: 'Lifecycle Configuration', path: '/admin/data-configuration', icon: Activity },
        { label: 'Health Score Configuration', path: '/admin/health-config', icon: Heart },
        { label: 'Workflow Configuration', path: '/settings/playbooks', icon: Workflow },
        { label: 'Gamification Settings', path: '/admin/gamification', icon: Trophy },
      ],
    },
    {
      title: 'Data Configuration',
      description: 'Manage dropdowns, fields, forms, and structured master data.',
      items: [
        { label: 'Data Configuration', path: '/admin/data-configuration', icon: Database },
      ],
    },
    {
      title: 'Knowledge Base Configuration',
      description: 'Organize Knowledge Base categories, tags, and visibility.',
      items: [
        { label: 'Categories & Tags', path: '/admin/data-configuration', icon: BookOpen },
        { label: 'Knowledge Base Articles', path: '/knowledge-base', icon: FileText },
      ],
    },
    {
      title: 'Integrations',
      description: 'Manage public API access, webhooks, logs, and developer docs.',
      items: [
        { label: 'API Management', path: '/admin/api-management', icon: KeyRound },
        { label: 'Webhook Management', path: '/admin/api-management#webhooks', icon: Zap },
      ],
    },
    {
      title: 'Platform Configuration',
      description: 'Configure the customer portal and AI platform behavior.',
      items: [
        { label: 'Customer Portal Configuration', path: '/admin/portal', icon: UsersRound },
        { label: 'AI Configuration', path: '/admin/ai-config', icon: Bot },
      ],
    },
  ];

  return (
    <div className="space-y-8 pb-12">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Admin Overview</h1>
          <p className="text-zinc-500 mt-1">Global performance metrics and system overview</p>
        </div>
        <button className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors">
          <Calendar className="w-4 h-4" />
          Export Report
        </button>
      </div>

      {/* Centralized Administration Hub */}
      <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-primary">Administration Center</p>
            <h2 className="text-2xl font-bold text-zinc-900">Single source of configuration</h2>
            <p className="mt-1 text-sm text-zinc-500">Configure users, lifecycle rules, master data, Knowledge Base structure, integrations, portal settings, and AI from one hub.</p>
          </div>
          <Link to="/admin/data-configuration" className="inline-flex h-10 items-center justify-center rounded-xl bg-zinc-900 px-4 text-sm font-bold text-white hover:bg-zinc-800">Open Data Configuration</Link>
        </div>
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {adminSections.map((section) => (
            <div key={section.title} className="rounded-2xl border border-zinc-100 bg-zinc-50 p-4">
              <h3 className="font-bold text-zinc-900">{section.title}</h3>
              <p className="mt-1 min-h-10 text-xs text-zinc-500">{section.description}</p>
              <div className="mt-3 space-y-2">
                {section.items.map((item) => (
                  <Link key={item.label} to={item.path} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-zinc-700 shadow-sm hover:text-primary">
                    <item.icon className="h-4 w-4 text-primary" />
                    {item.label}
                    <ArrowUpRight className="ml-auto h-3.5 w-3.5 text-zinc-400" />
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="roles-permissions" className="grid gap-4 md:grid-cols-3">
        {[
          ['roles-permissions', 'Roles & Permissions', 'Admin and CSM roles remain active today; granular permissions are represented in the admin roadmap and API key scopes.'],
          ['audit-logs', 'Audit Logs', 'Account/contact changes, API requests, and portal events are grouped here as the audit surface expands.'],
          ['knowledge-configuration', 'Knowledge Configuration', 'Categories and tags are managed through Data Configuration; articles live in the Knowledge Base module.'],
        ].map(([id, title, body]) => (
          <div id={id} key={title} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            <p className="font-bold text-zinc-900">{title}</p>
            <p className="mt-1 text-sm text-zinc-500">{body}</p>
          </div>
        ))}
      </section>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricCard title="Total Accounts" value={String(stats.totalAccounts)} trend="up" icon={Users} color="blue" />
        <MetricCard title="Total ARR"      value={String(stats.totalArr)}      trend="up" icon={DollarSign} color="primary" />
        <MetricCard title="Avg Health"     value={String(stats.avgHealth)}     trend="up" icon={Heart} color="rose" />
        <MetricCard title="Total CSMs"     value={String(stats.totalCsms)}     trend="up" icon={Activity} color="primary" />
        <MetricCard title="Open Tickets"   value={String(stats.ticketMetrics?.open ?? 0)} trend="up" icon={AlertTriangle} color="rose" />
      </div>

      {/* ── Retention & Revenue Metrics ────────────────────── */}
      <div>
        <h2 className="text-sm font-bold text-zinc-400 uppercase tracking-widest mb-4">
          Retention & Revenue Metrics
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {/* NRR */}
          <div className="bg-white p-5 rounded-2xl border border-zinc-200 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="w-4 h-4 text-emerald-500" />
              <p className="text-[10px] font-bold text-zinc-400 uppercase">NRR</p>
            </div>
            <p className={`text-2xl font-bold ${retentionColor(stats.nrr)}`}>{stats.nrr}%</p>
            <p className="text-[10px] text-zinc-400 mt-1">Net Revenue Retention</p>
          </div>
          {/* GRR */}
          <div className="bg-white p-5 rounded-2xl border border-zinc-200 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <ShieldCheck className="w-4 h-4 text-blue-500" />
              <p className="text-[10px] font-bold text-zinc-400 uppercase">GRR</p>
            </div>
            <p className={`text-2xl font-bold ${retentionColor(stats.grr, 90, 75)}`}>{stats.grr}%</p>
            <p className="text-[10px] text-zinc-400 mt-1">Gross Revenue Retention</p>
          </div>
          {/* Logo Retention */}
          <div className="bg-white p-5 rounded-2xl border border-zinc-200 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <Users className="w-4 h-4 text-violet-500" />
              <p className="text-[10px] font-bold text-zinc-400 uppercase">Logo Retention</p>
            </div>
            <p className={`text-2xl font-bold ${retentionColor(stats.logoRetention)}`}>{stats.logoRetention}%</p>
            <p className="text-[10px] text-zinc-400 mt-1">Accounts retained</p>
          </div>
          {/* Avg Time to Go-Live */}
          <div className="bg-white p-5 rounded-2xl border border-zinc-200 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <Clock className="w-4 h-4 text-amber-500" />
              <p className="text-[10px] font-bold text-zinc-400 uppercase">Avg Go-Live</p>
            </div>
            <p className={`text-2xl font-bold ${dayColor(stats.avgGoLiveDays)}`}>
              {stats.avgGoLiveDays !== null ? `${stats.avgGoLiveDays}d` : 'N/A'}
            </p>
            <p className="text-[10px] text-zinc-400 mt-1">Contract → Go-Live</p>
          </div>
          {/* Avg TTFV */}
          <div className="bg-white p-5 rounded-2xl border border-zinc-200 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <Zap className="w-4 h-4 text-primary" />
              <p className="text-[10px] font-bold text-zinc-400 uppercase">Avg TTFV</p>
            </div>
            <p className={`text-2xl font-bold ${dayColor(stats.avgTTFV)}`}>
              {stats.avgTTFV !== null ? `${stats.avgTTFV}d` : 'N/A'}
            </p>
            <p className="text-[10px] text-zinc-400 mt-1">Time to First Value</p>
          </div>
          {/* Module Adoption */}
          <div className="bg-white p-5 rounded-2xl border border-zinc-200 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <Activity className="w-4 h-4 text-rose-500" />
              <p className="text-[10px] font-bold text-zinc-400 uppercase">Module Adoption</p>
            </div>
            <p className={`text-2xl font-bold ${retentionColor(stats.avgModuleAdoption ?? 0, 80, 60)}`}>
              {stats.avgModuleAdoption !== null ? `${stats.avgModuleAdoption}%` : 'N/A'}
            </p>
            <p className="text-[10px] text-zinc-400 mt-1">Avg across accounts</p>
          </div>
        </div>
      </div>

      {/* Admin Quick Links */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Link to="/admin/users" className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm hover:border-primary transition-colors group">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center text-blue-600"><Users className="w-5 h-5" /></div>
              <div><p className="font-bold text-zinc-900">User Management</p><p className="text-xs text-zinc-500">Manage CSMs and roles</p></div>
            </div>
            <ArrowUpRight className="w-4 h-4 text-zinc-300 group-hover:text-primary transition-colors" />
          </div>
        </Link>
        <Link to="/admin/health-config" className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm hover:border-primary transition-colors group">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-primary/10 rounded-xl flex items-center justify-center text-primary"><Activity className="w-5 h-5" /></div>
              <div><p className="font-bold text-zinc-900">Health Config</p><p className="text-xs text-zinc-500">Adjust scoring weights</p></div>
            </div>
            <ArrowUpRight className="w-4 h-4 text-zinc-300 group-hover:text-primary transition-colors" />
          </div>
        </Link>
        <Link to="/admin/field-config" className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm hover:border-primary transition-colors group">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-primary/5 rounded-xl flex items-center justify-center text-primary"><Layout className="w-5 h-5" /></div>
              <div><p className="font-bold text-zinc-900">Field Config</p><p className="text-xs text-zinc-500">Manage custom fields</p></div>
            </div>
            <ArrowUpRight className="w-4 h-4 text-zinc-300 group-hover:text-primary transition-colors" />
          </div>
        </Link>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Health Distribution Pie */}
        <div className="bg-white p-8 rounded-3xl border border-zinc-200 shadow-sm">
          <h2 className="text-xl font-bold text-zinc-900 mb-8">Health Distribution</h2>
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <RePieChart>
                <Pie data={stats.healthData} cx="50%" cy="50%" innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value">
                  {stats.healthData.map((entry: any, index: number) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend verticalAlign="bottom" height={36} />
              </RePieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* ARR Growth Line Chart */}
        <div className="bg-white p-8 rounded-3xl border border-zinc-200 shadow-sm">
          <h2 className="text-xl font-bold text-zinc-900 mb-6">ARR Trend</h2>
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={stats.growthData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} tickFormatter={v => `${v}M`} />
                <Tooltip formatter={(v: any) => [`${v}M`, 'ARR']} />
                <Line type="monotone" dataKey="arr" stroke="var(--color-primary, #6366f1)" strokeWidth={2} dot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* CSM Performance Table */}
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-zinc-100">
          <h2 className="text-lg font-bold text-zinc-900 flex items-center gap-2">
            <Users className="w-5 h-5 text-zinc-400" />
            CSM Performance
          </h2>
        </div>
        <div className="space-y-3 p-4 md:hidden">
          {stats.csmPerformance.map((row: any, i: number) => (
            <article key={i} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <h3 className="text-base font-semibold text-zinc-900">{row.name}</h3>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Accounts</dt><dd className="mt-1 text-zinc-800">{row.accounts}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">ARR</dt><dd className="mt-1 font-semibold text-zinc-900">{row.arr}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Avg Health</dt><dd className="mt-1 text-zinc-800">{row.health}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">NRR</dt><dd className={`mt-1 font-semibold ${retentionColor(row.nrr ?? 100)}`}>{row.nrr ?? 'N/A'}%</dd></div>
              </dl>
              <button type="button" className="mt-4 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm font-semibold text-zinc-700">Review CSM</button>
            </article>
          ))}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-zinc-50 text-zinc-500 text-xs uppercase tracking-wider">
                <th className="px-6 py-4 font-semibold">CSM</th>
                <th className="px-6 py-4 font-semibold">Accounts</th>
                <th className="px-6 py-4 font-semibold">ARR</th>
                <th className="px-6 py-4 font-semibold">Avg Health</th>
                <th className="px-6 py-4 font-semibold">NRR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {stats.csmPerformance.map((row: any, i: number) => (
                <tr key={i} className="hover:bg-zinc-50 transition-colors">
                  <td className="px-6 py-4 font-semibold text-zinc-900">{row.name}</td>
                  <td className="px-6 py-4 text-zinc-600">{row.accounts}</td>
                  <td className="px-6 py-4 font-semibold text-zinc-900">{row.arr}</td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <div className="w-16 bg-zinc-100 rounded-full h-1.5">
                        <div className={`h-1.5 rounded-full ${row.health >= 70 ? 'bg-emerald-500' : row.health >= 40 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${row.health}%` }} />
                      </div>
                      <span className="text-xs font-medium text-zinc-600">{row.health}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`text-sm font-bold ${retentionColor(row.nrr ?? 100)}`}>{row.nrr ?? 'N/A'}%</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* At-Risk Accounts */}
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-zinc-100 flex items-center justify-between">
          <h2 className="text-lg font-bold text-zinc-900 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" />
            High-Value At-Risk
          </h2>
        </div>
        <div className="space-y-3 p-4 md:hidden">
          {stats.atRisk.map((row: any, i: number) => (
            <article key={i} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-zinc-900">{row.name}</h3>
                <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700">{row.health} health</span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">ARR</dt><dd className="mt-1 font-semibold text-zinc-900">{row.arr}</dd></div>
                <div><dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">Risk reason</dt><dd className="mt-1 text-zinc-700">{row.reason}</dd></div>
              </dl>
              <button type="button" className="mt-4 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm font-semibold text-zinc-700">Review account</button>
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
                  <td className="px-6 py-4 font-semibold text-zinc-900">{row.arr}</td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <div className="w-16 bg-zinc-100 rounded-full h-1.5 max-w-[60px]">
                        <div className={`h-1.5 rounded-full ${row.health < 40 ? 'bg-rose-500' : 'bg-amber-500'}`} style={{ width: `${row.health}%` }} />
                      </div>
                      <span className="text-xs font-medium text-zinc-600">{row.health}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span className="px-2 py-1 bg-zinc-100 text-zinc-600 rounded text-xs">{row.reason}</span>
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
