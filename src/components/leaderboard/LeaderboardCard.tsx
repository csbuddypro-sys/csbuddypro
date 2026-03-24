import { Trophy, Medal, Star, Flame, Award } from 'lucide-react';
import { motion } from 'motion/react';

interface LeaderboardUser {
  rank: number;
  name: string;
  points: number;
  streak: number;
  badges: string[];
  isCurrentUser?: boolean;
}

export default function LeaderboardCard({ user }: { user: LeaderboardUser }) {
  const getRankIcon = (rank: number) => {
    switch (rank) {
      case 1: return <Trophy className="w-6 h-6 text-amber-400" />;
      case 2: return <Medal className="w-6 h-6 text-zinc-400" />;
      case 3: return <Medal className="w-6 h-6 text-amber-700" />;
      default: return <span className="text-lg font-bold text-zinc-400 w-6 text-center">{rank}</span>;
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      className={`flex items-center gap-6 p-6 rounded-2xl border transition-all ${
        user.isCurrentUser 
          ? 'bg-primary/10 border-primary/20 shadow-md ring-2 ring-primary ring-offset-2' 
          : 'bg-white border-zinc-200 hover:border-zinc-300 shadow-sm'
      }`}
    >
      <div className="flex items-center justify-center w-10">
        {getRankIcon(user.rank)}
      </div>

      <div className="w-12 h-12 bg-zinc-100 rounded-full flex items-center justify-center font-bold text-zinc-600 text-lg">
        {user.name.charAt(0)}
      </div>

      <div className="flex-1">
        <div className="flex items-center gap-2">
          <h3 className="font-bold text-zinc-900">{user.name}</h3>
          {user.isCurrentUser && (
            <span className="px-2 py-0.5 bg-primary text-white text-[10px] font-bold rounded-full uppercase tracking-wider">
              You
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 mt-1">
          <div className="flex items-center gap-1 text-xs text-zinc-500">
            <Flame className="w-3 h-3 text-orange-500" />
            {user.streak} week streak
          </div>
          <div className="flex gap-1">
            {user.badges.map((badge, i) => (
              <div key={i} className="p-1 bg-zinc-100 rounded-full" title={badge}>
                <Award className="w-3 h-3 text-zinc-400" />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="text-right">
        <p className="text-2xl font-bold text-zinc-900">{user.points.toLocaleString()}</p>
        <p className="text-xs font-medium text-zinc-400 uppercase tracking-wider">Points</p>
      </div>
    </motion.div>
  );
}
