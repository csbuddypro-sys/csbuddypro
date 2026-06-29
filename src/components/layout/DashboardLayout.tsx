import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../auth';
import Sidebar from './Sidebar';
import BrandLogo from '../BrandLogo';

export default function DashboardLayout() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-zinc-50 gap-4">
        <BrandLogo className="h-16 w-auto object-contain animate-pulse" />
        <div className="w-48 h-1 bg-zinc-200 rounded-full overflow-hidden">
          <div className="w-1/2 h-full bg-primary animate-[loading_1.5s_ease-in-out_infinite]" />
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="flex min-h-screen bg-zinc-50">
      <Sidebar />
      <main className="flex-1 overflow-y-auto p-8">
        <div className="max-w-7xl mx-auto min-h-full flex flex-col">
          <Outlet />
          <footer className="mt-10 border-t border-zinc-200 pt-4 text-center text-xs text-zinc-400">
            Powered by CSBuddyPro
          </footer>
        </div>
      </main>
    </div>
  );
}
