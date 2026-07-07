import { useState, useEffect, useMemo } from 'react';
import {
  Trophy, Star, Award, Zap, Target,
  ShieldCheck, Download, RefreshCw
} from 'lucide-react';
import { useAuth } from '../auth';
import { exportToCSV } from '../lib/csv';

interface LeaderboardUser {
  id: string;
  name: string;
  email: string;
  role: string;
  accountCount: number;
  totalArr: string;
  avgHealth: number;
  qbrCompleted: number;
  churnCount: number;
  totalPoints?: number;
  qbrPoints?: number;
  healthPoints?: number;
  ticketPoints?: number;
  churnPoints?: number;
  recentEvents?: any[];
}

const BADGES = [
  { label: 'QBR Champion',     icon: ShieldCheck, color: 'text-primary',    condition: (u: LeaderboardUser) => u.qbrCompleted >= 5 },
  { label: 'Zero Churn Hero',  icon: Trophy,      color: 'text-amber-500',  condition: (u: LeaderboardUser) => u.churnCount === 0 },
  { label: 'Onboarding Star',  icon: Star,        color: 'text-blue-500',   condition: (u: LeaderboardUser) => u.accountCount >= 5 },
  { label: 'Expansion King',   icon: Zap,         color: 'text-rose-500',   condition: (u: LeaderboardUser) => u.avgHealth >= 80 },
];

const getPoints = (u: LeaderboardUser) => Number(u.totalPoints ?? 0);

const getRankIcon = (rank: number) => {
  if (rank === 1) return <Trophy className="w-5 h-5 text-amber-400" />;
  if (rank === 2) return <Trophy className="w-5 h-5 text-zinc-400" />;
  if (rank === 3) return <Trophy className="w-5 h-5 text-amber-700" />;
  return <span className="text-sm font-bold text-zinc-400">#{rank}</span>;
};

export default function Leaderboard() {
  const user = useAuth();
  const [csms, setCsms] = useState<LeaderboardUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('monthly');

  const fetchLeaderboard = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/leaderboard?period=${period}`);
      const data = await res.json();
      if (Array.isArray(data)) setCsms(data);
    } catch (err) {
      console.error('Error fetching leaderboard', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchLeaderboard(); }, [period]);

  const ranked = useMemo(() =>
    [...csms]
      .map(u => ({ ...u, points: getPoints(u) }))
      .sort((a, b) => b.points - a.points)
      .map((u, i) => ({ ...u, rank: i + 1 })),
    [csms]
  );

  const currentUser = ranked.find(u => u.id === (user as any)?.id);

  const handleExport = () => {
    exportToCSV(
      ranked.map(u => ({
        Rank: u.rank,
        Name: u.name,
        Points: u.points,
        Accounts: u.accountCount,
        'Avg Health': u.avgHealth,
        'QBR Points': u.qbrPoints ?? 0,
        'Health Points': u.healthPoints ?? 0,
        'Ticket Points': u.ticketPoints ?? 0,
        'QBRs Completed': u.qbrCompleted,
        'Churn Count': u.churnCount,
        'Total ARR': u.totalArr,
      })),
      'leaderboard'
    );
  };

  if (loading) {
    return (
      <div className="animate-pulse space-y-8">
        <div className="h-8 w-48 bg-zinc-200 rounded" />
        <div className="space-y-4">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="h-20 bg-zinc-100 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">CSM Leaderboard</h1>
          <p className="text-zinc-500 mt-1">
            Celebrate team success and individual achievements
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select value={period} onChange={(e) => setPeriod(e.target.value)} className="px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium">
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
          </select>
          <button
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            onClick={fetchLeaderboard}
            className="p-2 hover:bg-zinc-100 rounded-lg text-zinc-400 hover:text-zinc-700 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-4 bg-white p-2 rounded-xl border border-zinc-200 shadow-sm">
            <div className="flex items-center gap-2 px-3 py-1 bg-primary/10 text-primary rounded-lg text-sm font-bold">
              <Star className="w-4 h-4 fill-primary" />
              Live Season
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main leaderboard */}
        <div className="lg:col-span-2 space-y-3">
          {ranked.length === 0 ? (
            <div className="bg-white rounded-2xl border border-zinc-200 p-12 text-center text-zinc-400">
              <Trophy className="w-10 h-10 mx-auto mb-3 opacity-40" />
              <p className="font-medium">No CSMs found</p>
              <p className="text-sm mt-1">Add users to see the leaderboard</p>
            </div>
          ) : (
            ranked.map(u => {
              const earnedBadges = BADGES.filter(b => b.condition(u));
              const isMe = u.id === (user as any)?.id;

              return (
                <div
                  key={u.id}
                  className={`bg-white rounded-2xl border shadow-sm p-5 transition-all ${
                    isMe
                      ? 'border-primary ring-2 ring-primary/10'
                      : 'border-zinc-200 hover:border-zinc-300'
                  }`}
                >
                  <div className="flex items-center gap-4">
                    {/* Rank */}
                    <div className="w-8 flex items-center justify-center flex-shrink-0">
                      {getRankIcon(u.rank)}
                    </div>

                    {/* Avatar */}
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-white flex-shrink-0 ${
                      u.rank === 1 ? 'bg-amber-400'
                        : u.rank === 2 ? 'bg-zinc-400'
                        : u.rank === 3 ? 'bg-amber-700'
                        : 'bg-zinc-200 text-zinc-600'
                    }`}>
                      {u.name?.charAt(0) ?? 'U'}
                    </div>

                    {/* Name + badges */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-zinc-900">{u.name}</span>
                        {isMe && (
                          <span className="text-[10px] font-bold bg-primary/10 text-primary px-2 py-0.5 rounded-full uppercase tracking-wider">
                            You
                          </span>
                        )}
                        {earnedBadges.map(b => (
                          <span
                            key={b.label}
                            className="text-[10px] font-bold bg-zinc-100 text-zinc-600 px-2 py-0.5 rounded-full flex items-center gap-1"
                          >
                            <b.icon className={`w-3 h-3 ${b.color}`} />
                            {b.label}
                          </span>
                        ))}
                      </div>
                      {/* Stats row */}
                      <div className="flex gap-4 mt-1 text-xs text-zinc-400 flex-wrap">
                        <span>{u.accountCount} accounts</span>
                        <span>Avg health {u.avgHealth}</span>
                        <span>{u.qbrCompleted} QBRs</span>
                        <span>QBR {u.qbrPoints ?? 0} pts</span>
                        <span>Health {u.healthPoints ?? 0} pts</span>
                        <span>Tickets {u.ticketPoints ?? 0} pts</span>
                        <span>{u.totalArr} ARR</span>
                      </div>
                    </div>

                    {/* Points */}
                    <div className="text-right flex-shrink-0">
                      <p className="text-2xl font-bold text-zinc-900">
                        {u.points}
                      </p>
                      <p className="text-xs text-zinc-400 uppercase tracking-wider">
                        pts
                      </p>
                    </div>
                  </div>

                  {/* Mini health bar */}
                  <div className="mt-3 ml-[88px]">
                    <div className="w-full bg-zinc-100 rounded-full h-1">
                      <div
                        className={`h-1 rounded-full transition-all ${
                          u.avgHealth >= 70 ? 'bg-emerald-500'
                            : u.avgHealth >= 40 ? 'bg-amber-500'
                            : 'bg-rose-500'
                        }`}
                        style={{ width: `${u.avgHealth}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Your rank card */}
          {currentUser && (
            <div className="bg-primary p-6 rounded-2xl text-white">
              <p className="text-primary/70 text-sm font-medium mb-1">Your Rank</p>
              <p className="text-4xl font-bold">#{currentUser.rank}</p>
              <p className="text-primary/70 text-sm mt-1">
                {currentUser.points} points
              </p>
              <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-primary/60 text-xs">QBRs Done</p>
                  <p className="font-bold">{currentUser.qbrCompleted}</p>
                </div>
                <div>
                  <p className="text-primary/60 text-xs">Avg Health</p>
                  <p className="font-bold">{currentUser.avgHealth}</p>
                </div>
                <div>
                  <p className="text-primary/60 text-xs">Accounts</p>
                  <p className="font-bold">{currentUser.accountCount}</p>
                </div>
                <div>
                  <p className="text-primary/60 text-xs">Churns</p>
                  <p className="font-bold">{currentUser.churnCount}</p>
                </div>
              </div>
            </div>
          )}

          {/* How to earn points */}
          <div className="bg-zinc-900 p-6 rounded-2xl text-white">
            <h3 className="font-bold mb-4">How to earn points</h3>
            <div className="space-y-4 text-sm">
              {[
                { icon: ShieldCheck, color: 'text-primary',   label: 'QBR early/on time',      pts: '+10 / +8 pts' },
                { icon: Zap,         color: 'text-amber-400', label: 'Health Improved',     pts: '+15 pts' },
                { icon: Target,      color: 'text-emerald-400',label: 'QBR Coverage Bonus',   pts: '+20 pts' },
                { icon: Trophy,      color: 'text-rose-400',  label: 'Churn Logged',        pts: '-20 pts' },
              ].map(item => (
                <div key={item.label} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-1.5 bg-white/10 rounded-lg">
                      <item.icon className={`w-4 h-4 ${item.color}`} />
                    </div>
                    <span className="text-zinc-300">{item.label}</span>
                  </div>
                  <span className="font-bold text-xs text-zinc-400">{item.pts}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Available badges */}
          <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
            <h2 className="text-lg font-bold text-zinc-900 mb-4 flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-500" />
              Available Badges
            </h2>
            <div className="grid grid-cols-2 gap-3">
              {BADGES.map(b => {
                const earned = currentUser ? b.condition(currentUser) : false;
                return (
                  <div
                    key={b.label}
                    className={`p-3 rounded-xl flex flex-col items-center text-center gap-2 ${
                      earned ? 'bg-primary/5 border border-primary/20' : 'bg-zinc-50'
                    }`}
                  >
                    <b.icon className={`w-6 h-6 ${earned ? b.color : 'text-zinc-300'}`} />
                    <span className="text-[10px] font-bold text-zinc-600 uppercase tracking-tight">
                      {b.label}
                    </span>
                    {earned && (
                      <span className="text-[9px] font-bold text-primary uppercase">Earned</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
