import { useEffect, useState } from 'react';
import { exportToCSV } from '../lib/csv';

export default function FormSubmissions() {
  const [sales, setSales] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<any[]>([]);

  const load = async () => {
    const [salesRes, feedbackRes] = await Promise.all([
      fetch('/api/forms/submissions/sales-handoff'),
      fetch('/api/forms/submissions/customer-feedback'),
    ]);
    setSales((await salesRes.json()) || []);
    setFeedback((await feedbackRes.json()) || []);
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6 pb-12">
      <h1 className="text-3xl font-bold text-zinc-900">Form Submissions</h1>

      <div className="bg-white border border-zinc-200 rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-zinc-900">Sales Handoff Submissions</h2>
          <button onClick={() => exportToCSV(sales, 'sales_handoff_submissions')} className="px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm">Export CSV</button>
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
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-zinc-900">NPS / Customer Feedback Submissions</h2>
          <button onClick={() => exportToCSV(feedback, 'customer_feedback_submissions')} className="px-3 py-2 bg-white border border-zinc-200 rounded-lg text-sm">Export CSV</button>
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
    </div>
  );
}
