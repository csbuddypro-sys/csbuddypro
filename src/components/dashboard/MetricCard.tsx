import { LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';

interface MetricCardProps {
  title: string;
  value: string | number;
  change?: string;
  trend?: 'up' | 'down' | 'neutral';
  icon: LucideIcon;
  color?: string;
}

export default function MetricCard({ title, value, change, trend, icon: Icon, color = 'primary' }: MetricCardProps) {
  const colorClasses: Record<string, string> = {
    primary: 'bg-primary/10 text-primary',
    blue: 'bg-primary/10 text-primary',
    amber: 'bg-secondary/15 text-secondary',
    rose: 'bg-rose-50 text-rose-600',
    indigo: 'bg-primary/10 text-primary',
  };

  return (
    <motion.div
      whileHover={{ y: -2 }}
      className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm"
    >
      <div className="flex items-center justify-between mb-4">
        <div className={`p-2 rounded-xl ${colorClasses[color]}`}>
          <Icon className="w-5 h-5" />
        </div>
        {change && (
          <span className={`text-xs font-medium px-2 py-1 rounded-full ${
            trend === 'up' ? 'bg-primary/10 text-primary' : 
            trend === 'down' ? 'bg-rose-50 text-rose-600' : 
            'bg-zinc-50 text-zinc-600'
          }`}>
            {change}
          </span>
        )}
      </div>
      <h3 className="text-sm font-medium text-zinc-500">{title}</h3>
      <p className="text-2xl font-bold text-zinc-900 mt-1">{value}</p>
    </motion.div>
  );
}
