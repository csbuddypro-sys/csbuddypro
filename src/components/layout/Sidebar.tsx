import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../../auth';
import {
  LayoutDashboard,
  Users,
  ClipboardList,
  Target,
  Settings,
  LogOut,
  Lock,
  ChevronRight,
  Briefcase,
  PieChart,
  TrendingDown,
  Kanban,
  Activity,
  CheckSquare,
  Contact,
  FilePlus2,
  UsersRound,
  Workflow,
  Ticket,
  BrainCircuit,
  Bot,
  DatabaseZap,
  KeyRound,
  PlugZap,
  Database,
  Trophy,
  X
} from 'lucide-react';
import { cn } from '../../lib/utils';
import BrandLogo from '../BrandLogo';

const navigationSections = [
  {
    title: 'Customer Success',
    items: [
      { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard' },
      { icon: Briefcase, label: 'Accounts', path: '/accounts' },
      { icon: Contact, label: 'Contacts', path: '/contacts' },
      { icon: ClipboardList, label: 'Onboarding', path: '/onboarding' },
      { icon: Kanban, label: 'Pipeline', path: '/pipeline' },
      { icon: PieChart, label: 'QBR Tracker', path: '/qbr' },
      { icon: TrendingDown, label: 'Churn Records', path: '/churn' },
      { icon: Target, label: 'Goals', path: '/goals' },
      { icon: CheckSquare, label: 'Tasks', path: '/tasks' },
      { icon: Ticket, label: 'Tickets', path: '/tickets' },
    ],
  },
  {
    title: 'Knowledge',
    items: [
      { icon: Users, label: 'Knowledge Base', path: '/knowledge-base' },
    ],
  },
  {
    title: 'Automation',
    items: [
      { icon: Workflow, label: 'Playbook Setup', path: '/settings/playbooks' },
      { icon: BrainCircuit, label: 'AI Predictions', path: '/insights/ai-prioritization' },
      { icon: DatabaseZap, label: 'Form Submissions', path: '/forms/submissions' },
      { icon: FilePlus2, label: 'Sales Handoff Form', path: '/forms/sales-handoff' },
      { icon: UsersRound, label: 'Persona Setup', path: '/settings/personas' },
    ],
  },
];

const adminItems = [
  { icon: Settings, label: 'Admin Panel', path: '/admin/dashboard' },
  { icon: Users, label: 'User Management', path: '/admin/users' },
  { icon: Briefcase, label: 'Archived Accounts', path: '/admin/accounts/archived' },
  { icon: Lock, label: 'Roles & Permissions', path: '/admin/dashboard#roles-permissions' },
  { icon: Activity, label: 'Health Score Configuration', path: '/admin/health-config' },
  { icon: Workflow, label: 'Workflow Configuration', path: '/settings/playbooks' },
  { icon: Database, label: 'Data Configuration', path: '/admin/data-configuration' },
  { icon: Users, label: 'Customer Portal Configuration', path: '/admin/portal' },
  { icon: Settings, label: 'Branding', path: '/admin/branding' },
  { icon: Bot, label: 'AI Configuration', path: '/admin/ai-config' },
  { icon: KeyRound, label: 'API Management', path: '/admin/api-management' },
  { icon: PlugZap, label: 'Integrations Hub', path: '/admin/integrations' },
  { icon: Activity, label: 'Webhook Management', path: '/admin/webhooks' },
  { icon: Trophy, label: 'Gamification Settings', path: '/admin/gamification' },
];

type SidebarProps = {
  isOpen?: boolean;
  onClose?: () => void;
};

export default function Sidebar({ isOpen = false, onClose }: SidebarProps) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [notificationCount, setNotificationCount] = useState(0);

  useEffect(() => {
    fetch('/api/notifications')
      .then(res => res.json())
      .then(data => setNotificationCount(Array.isArray(data) ? data.filter((n: any) => !n.isRead).length : 0))
      .catch(() => setNotificationCount(0));
  }, [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <aside
      className={cn(
        "fixed inset-y-0 left-0 z-40 flex h-screen w-72 flex-col border-r border-zinc-200 bg-white shadow-xl transition-transform duration-300 ease-in-out lg:sticky lg:top-0 lg:translate-x-0 lg:shadow-sm",
        isOpen ? "translate-x-0" : "-translate-x-full"
      )}
    >
      <div className="px-5 py-5 border-b border-zinc-100 bg-gradient-to-b from-zinc-50 to-white">
        <div className="mb-3 flex justify-end lg:hidden">
          <button onClick={onClose} aria-label="Close navigation" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm">
          <BrandLogo className="h-10 w-10 rounded-md object-cover ring-1 ring-zinc-200" showWordmark showPowered />
        </div>
      </div>

      <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
        {navigationSections.map((section) => (
          <div key={section.title} className="space-y-1">
            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2 px-2">
              {section.title}
            </div>
            {section.items.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                onClick={onClose}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors",
                  location.pathname === item.path
                    ? "bg-primary/10 text-primary"
                    : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                )}
              >
                <item.icon className="w-5 h-5" />
                {item.label}
                {location.pathname === item.path && (
                  <ChevronRight className="w-4 h-4 ml-auto" />
                )}
              </Link>
            ))}
          </div>
        ))}

        {user?.role === 'admin' && (
          <>
            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mt-8 mb-2 px-2">
              Administration
            </div>
            {adminItems.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                onClick={onClose}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors",
                  location.pathname === item.path
                    ? "bg-primary/10 text-primary"
                    : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                )}
              >
                <item.icon className="w-5 h-5" />
                {item.label}
              </Link>
            ))}
          </>
        )}
      </nav>

      <div className="p-4 border-t border-zinc-100 space-y-4">
        <div className="px-2">
          <div className="flex items-center justify-between rounded-lg border border-secondary/20 bg-secondary/10 px-3 py-2">
            <span className="text-xs font-semibold text-zinc-700">Action Notifications</span>
            <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-secondary text-white text-[10px] font-bold px-1.5 py-0.5">
              {notificationCount}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-3 px-2">
          <div className="w-10 h-10 bg-zinc-100 rounded-full flex items-center justify-center font-bold text-zinc-600">
            {user?.name?.charAt(0) || 'U'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-zinc-900 truncate">{user?.name}</p>
            <p className="text-xs text-zinc-500 truncate capitalize">{user?.role}</p>
          </div>
        </div>
<button
  onClick={() => { onClose?.(); navigate('/change-password'); }}
  className="flex items-center gap-3 w-full px-3 py-2 rounded-lg text-sm text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700 transition-colors"
>
  <Lock className="w-4 h-4" />
  <span>Change Password</span>
</button>

<button
  onClick={() => { onClose?.(); handleLogout(); }}
  className="flex items-center gap-3 w-full px-3 py-2 rounded-lg text-sm text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700 transition-colors"
>
  <LogOut className="w-4 h-4" />
  <span>Logout</span>
</button>
      </div>
    </aside>
  );
}
