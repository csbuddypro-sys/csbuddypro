import { useState } from 'react';
import { Menu } from 'lucide-react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../auth';
import Sidebar from './Sidebar';
import BrandLogo from '../BrandLogo';

export default function DashboardLayout() {
  const { user, loading } = useAuth();
  const [isSidebarOpen, setSidebarOpen] = useState(false);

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
      {isSidebarOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-black/50 transition-opacity lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />
      <main className="flex-1 overflow-y-auto p-4 pt-20 sm:p-6 sm:pt-20 lg:p-8">
        <button
          type="button"
          aria-label="Open navigation"
          onClick={() => setSidebarOpen((open) => !open)}
          className="fixed left-4 top-4 z-20 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 shadow-sm transition hover:bg-zinc-50 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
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
