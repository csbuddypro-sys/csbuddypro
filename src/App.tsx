import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { AuthProvider } from './auth';
import Login from './pages/Login';
import Signup from './pages/Signup';
import Dashboard from './pages/Dashboard';
import Accounts from './pages/Accounts';
import AccountDetail from './pages/AccountDetail';
import Onboarding from './pages/Onboarding';
import QBR from './pages/QBR';
import ChurnRecords from './pages/ChurnRecords';
import Offboarding from './pages/Offboarding';
import Leaderboard from './pages/Leaderboard';
import Goals from './pages/Goals';
import AdminDashboard from './pages/AdminDashboard';
import AdminUsers from './pages/AdminUsers';
import AdminHealthConfig from './pages/AdminHealthConfig';

import DashboardLayout from './components/layout/DashboardLayout';
import ChangePassword from './pages/ChangePassword';
import Tasks from './pages/Tasks';
import Pipeline from './pages/Pipeline';
import Contacts from './pages/Contacts';
import AccountEditPage from './pages/AccountEditPage';
import ContactDetailPage from './pages/ContactDetailPage';
import ContactEditPage from './pages/ContactEditPage';
import ContactCreatePage from './pages/ContactCreatePage';
import SalesHandoffForm from './pages/SalesHandoffForm';
import PublicForm from './pages/PublicForm';
import PersonaSetup from './pages/PersonaSetup';
import PlaybookSetup from './pages/PlaybookSetup';
import PortalAdmin from './pages/PortalAdmin';
import CustomerPortal from './pages/CustomerPortal';
import Tickets from './pages/Tickets';
import AIPrioritization from './pages/AIPrioritization';
import AdminAISettings from './pages/AdminAISettings';
import FormSubmissions from './pages/FormSubmissions';
import KnowledgeBase from './pages/KnowledgeBase';
import KnowledgeBaseArticle from './pages/KnowledgeBaseArticle';
import ApiManagement from './pages/ApiManagement';
import DataConfigurationHub from './pages/DataConfigurationHub';
import ArchivedAccounts from './pages/ArchivedAccounts';
import BrandingSettings from './pages/BrandingSettings';
import GamificationSettings from './pages/GamificationSettings';
import IntegrationsHub from './pages/IntegrationsHub';

export default function App() {
  const [isEmpty, setIsEmpty] = useState<boolean | null>(null);

  useEffect(() => {
    const abortController = new AbortController();

    const bootstrap = async () => {
      try {
        const res = await fetch('/api/auth/check-empty', { signal: abortController.signal });
        if (!res.ok) throw new Error(`check-empty failed: ${res.status}`);
        const data = await res.json();
        setIsEmpty(Boolean(data?.isEmpty));
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        console.error('Failed to check initial auth state:', err);
        // Fail open to signup instead of rendering a blank page forever.
        setIsEmpty(true);
      }
    };

    bootstrap();

    return () => {
      abortController.abort();
    };
  }, []);

  if (isEmpty === null) {
    return (
      <div className="min-h-screen bg-zinc-50 flex items-center justify-center text-zinc-500">
        Loading…
      </div>
    );
  }

  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/public/forms/:token" element={<PublicForm />} />
          <Route path="/portal" element={<CustomerPortal />} />
          <Route path="/knowledge-base/:id" element={<KnowledgeBaseArticle />} />
          {isEmpty ? (
            <>
              <Route path="/signup" element={<Signup />} />
              <Route path="*" element={<Navigate to="/signup" replace />} />
            </>
          ) : (
            <>
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<Signup />} />

              <Route element={<DashboardLayout />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/accounts" element={<Accounts />} />
                <Route path="/accounts/archived" element={<ArchivedAccounts />} />
                <Route path="/admin/accounts/archived" element={<ArchivedAccounts />} />
                <Route path="/accounts/:id" element={<AccountDetail />} />
                <Route path="/accounts/:id/edit" element={<AccountEditPage />} />
                <Route path="/contacts" element={<Contacts />} />
                <Route path="/contacts/new" element={<ContactCreatePage />} />
                <Route path="/contacts/:id" element={<ContactDetailPage />} />
                <Route path="/contacts/:id/edit" element={<ContactEditPage />} />
                <Route path="/settings/personas" element={<PersonaSetup />} />
                <Route path="/settings/playbooks" element={<PlaybookSetup />} />
                <Route path="/forms/sales-handoff" element={<SalesHandoffForm />} />
                <Route path="/knowledge-base" element={<KnowledgeBase />} />
                <Route path="/onboarding" element={<Onboarding />} />
                <Route path="/qbr" element={<QBR />} />
                <Route path="/pipeline" element={<Pipeline />} />
                <Route path="/churn" element={<ChurnRecords />} />
                <Route path="/offboarding/:accountId" element={<Offboarding />} />
                <Route path="/goals" element={<Goals />} />
                <Route path="/leaderboard" element={<Leaderboard />} />
                <Route path="/tasks" element={<Tasks />} />
                <Route path="/tickets" element={<Tickets />} />
                <Route path="/insights/ai-prioritization" element={<AIPrioritization />} />
                <Route path="/forms/submissions" element={<FormSubmissions />} />
                <Route path="/change-password" element={<ChangePassword />} />

                {/* Admin Routes */}
                <Route path="/admin/dashboard" element={<AdminDashboard />} />
                <Route path="/admin/users" element={<AdminUsers />} />
                <Route path="/admin/health-config" element={<AdminHealthConfig />} />
                <Route path="/admin/field-config" element={<DataConfigurationHub />} />
                <Route path="/admin/data-configuration" element={<DataConfigurationHub />} />
                <Route path="/admin/portal" element={<PortalAdmin />} />
                <Route path="/admin/ai-config" element={<AdminAISettings />} />
                <Route path="/admin/api-management" element={<ApiManagement />} />
                <Route path="/admin/integrations" element={<IntegrationsHub />} />
                <Route path="/admin/webhooks" element={<ApiManagement initialSection="webhooks" />} />
                <Route path="/admin/branding" element={<BrandingSettings />} />
                <Route path="/admin/gamification" element={<GamificationSettings />} />
                <Route path="/settings/master-data" element={<DataConfigurationHub />} />
              </Route>

              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </>
          )}
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
