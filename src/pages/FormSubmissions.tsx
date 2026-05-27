import { useEffect, useState } from 'react';
import { exportToCSV } from '../lib/csv';

export default function FormSubmissions() {
  const [sales, setSales] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<any[]>([]);
  const [onboardingFeedback, setOnboardingFeedback] = useState<any[]>([]);
  const [supportFeedback, setSupportFeedback] = useState<any[]>([]);
  const [relationshipFeedback, setRelationshipFeedback] = useState<any[]>([]);
  const [shareLinks, setShareLinks] = useState<Record<string, string>>({});

  const load = async () => {
    const [salesRes, feedbackRes] = await Promise.all([
      fetch('/api/forms/submissions/sales-handoff'),
      fetch('/api/forms/submissions/customer-feedback'),
    ]);
    setSales((await salesRes.json()) || []);
    setFeedback((await feedbackRes.json()) || []);
    const [onboardingRes, supportRes, relationshipRes] = await Promise.all([
      fetch('/api/forms/submissions/stage-feedback/onboarding-feedback'),
      fetch('/api/forms/submissions/stage-feedback/support-feedback'),
      fetch('/api/forms/submissions/stage-feedback/relationship-feedback'),
    ]);
    setOnboardingFeedback((await onboardingRes.json()) || []);
    setSupportFeedback((await supportRes.json()) || []);
    setRelationshipFeedback((await relationshipRes.json()) || []);
  };

  useEffect(() => {
    load();
  }, []);

  const generateShareLink = async (formType: string) => {
    const res = await fetch('/api/forms/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formType, expiresInDays: 30 }),
    });
    const data = await res.json();
    if (data?.url) {
      setShareLinks((prev) => ({ ...prev, [formType]: `${window.location.origin}${data.url}` }));
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <h1 className="text-3xl font-bold text-zinc-900">Form Submissions</h1>
      <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
        <h2 className="text-lg font-semibold text-zinc-900">Stage-based Shareable Feedback Forms</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            { key: 'onboarding-feedback', label: 'Post-Onboarding' },
            { key: 'support-feedback', label: 'Support Closure' },
            { key: 'relationship-feedback', label: 'Quarterly/Annual Relationship' },
          ].map((f) => (
            <div key={f.key} className="border border-zinc-200 rounded-lg p-3 space-y-2">
              <p className="font-medium text-zinc-900 text-sm">{f.label}</p>
              <button onClick={() => generateShareLink(f.key)} className="px-3 py-2 bg-primary text-white rounded-lg text-sm">Generate Share Link</button>
              {shareLinks[f.key] && <input readOnly value={shareLinks[f.key]} className="w-full px-2 py-1 border border-zinc-200 rounded text-xs" />}
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 mb-3">
          <h2 className="text-lg font-semibold text-zinc-900">Sales Handoff Submissions</h2>
          <button onClick={() => exportToCSV(sales, 'sales_handoff_submissions')} className="px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm w-fit">Export CSV</button>
        </div>
        <div className="space-y-2 text-sm">
          {sales.length === 0 && <p className="text-zinc-500">No sales handoff submissions.</p>}
          {sales.map((s) => (
            <div key={s.id} className="border border-zinc-100 rounded-lg p-3">
              <p className="font-medium text-zinc-900">{s.accountName} • {s.dealType}</p>
              <p className="text-zinc-600">Value: {s.contractValue} | By: {s.createdByName || '—'}</p>
              <p className="text-zinc-500">{s.notes || 'No notes'}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 mb-3">
          <h2 className="text-lg font-semibold text-zinc-900">NPS / Customer Feedback Submissions</h2>
          <button onClick={() => exportToCSV(feedback, 'customer_feedback_submissions')} className="px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm w-fit">Export CSV</button>
        </div>
        <div className="space-y-2 text-sm">
          {feedback.length === 0 && <p className="text-zinc-500">No customer feedback submissions.</p>}
          {feedback.map((f) => (
            <div key={f.id} className="border border-zinc-100 rounded-lg p-3">
              <p className="font-medium text-zinc-900">{f.accountName || f.accountId}</p>
              <p className="text-zinc-600">NPS: {f.nps ?? '—'} | CSAT: {f.csat ?? '—'} | By: {f.submittedByName || '—'}</p>
              <p className="text-zinc-500">{f.feedback || 'No feedback text'}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 mb-3">
          <h2 className="text-lg font-semibold text-zinc-900">Post-Onboarding Feedback</h2>
          <button onClick={() => exportToCSV(onboardingFeedback, 'onboarding_feedback_submissions')} className="px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm w-fit">Export CSV</button>
        </div>
        <p className="text-sm text-zinc-600">Responses: {onboardingFeedback.length}</p>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 mb-3">
          <h2 className="text-lg font-semibold text-zinc-900">Customer Support Feedback</h2>
          <button onClick={() => exportToCSV(supportFeedback, 'support_feedback_submissions')} className="px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm w-fit">Export CSV</button>
        </div>
        <p className="text-sm text-zinc-600">Responses: {supportFeedback.length}</p>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 mb-3">
          <h2 className="text-lg font-semibold text-zinc-900">General Relationship (Relational NPS)</h2>
          <button onClick={() => exportToCSV(relationshipFeedback, 'relationship_feedback_submissions')} className="px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm w-fit">Export CSV</button>
        </div>
        <p className="text-sm text-zinc-600">Responses: {relationshipFeedback.length}</p>
      </div>
    </div>
  );
}
