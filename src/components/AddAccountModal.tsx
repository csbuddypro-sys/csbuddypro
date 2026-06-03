import { useState, useEffect } from 'react';
import { X, ChevronRight, ChevronLeft, Upload, User, Building2, DollarSign, Users } from 'lucide-react';

type Props = {
  onClose: () => void;
  onSuccess: () => void;
};

type CSMUser = { id: string; name: string; email: string };

const STEPS = ['Basic Info', 'Financials', 'Assign CSM', 'Customer Contacts', 'Review'];

const emptyForm = {
  // Step 1 — Basic
  name: '',
  tier: 'Bronze',
  status: 'Onboarding started',
  location: '',
  employees: '',
  notes: '',
  modulesPurchased: '',
  // Step 2 — Financials
  arr: '',
  mrr: '',
  billingCycle: '',
  contractSignedDate: '',
  paymentReceivedDate: '',
  subscriptionStartedOn: '',
  anticipatedGoLiveDate: '',
  renewalDate: '',
  agreementDocUrl: '',
  phSalesContact: '',
  // Step 3 — CSM
  primaryCsmId: '',
  secondaryCsmId: '',
  secondary2CsmId: '',
  // Step 4 — Contacts
  primaryContactName: '',
  primaryContactEmail: '',
  primaryContactPhone: '',
  primaryContactDesignation: '',
  secondaryContactName: '',
  secondaryContactEmail: '',
  secondaryContactPhone: '',
  hrContactName: '',
  hrContactEmail: '',
  financeContactName: '',
  financeContactEmail: '',
};

export default function AddAccountModal({ onClose, onSuccess }: Props) {
  const [mode, setMode] = useState<'choose' | 'guided' | 'quick' | 'bulk'>('choose');
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(emptyForm);
  const [csmUsers, setCsmUsers] = useState<CSMUser[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Bulk upload state
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const [bulkResults, setBulkResults] = useState<any>(null);
  const [bulkLoading, setBulkLoading] = useState(false);

  useEffect(() => {
    fetch('/api/csm-users', {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
    })
      .then(r => r.json())
      .then(setCsmUsers)
      .catch(() => {});
  }, []);

  const f = (field: keyof typeof emptyForm, val: string) =>
    setForm(prev => ({ ...prev, [field]: val }));

  const validateStep = () => {
    if (mode === 'guided' || mode === 'quick') {
      if (step === 0 && !form.name) { setError('Organisation Name is required'); return false; }
      if (step === 1 && !form.renewalDate) { setError('Renewal Date is required'); return false; }
    }
    setError('');
    return true;
  };

  const handleSubmit = async () => {
    if (!form.name || !form.renewalDate) {
      setError('Organisation Name and Renewal Date are required');
      return;
    }
    setSaving(true);
    try {
      const token = localStorage.getItem('token');

      // Create account
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name:                  form.name,
          tier:                  form.tier,
          status:                form.status,
          location:              form.location || null,
          employees:             form.employees ? Number(form.employees) : null,
          notes:                 form.notes || null,
          modulesPurchased:      form.modulesPurchased || null,
          arr:                   form.arr || '0',
          mrr:                   form.mrr || '0',
          billingCycle:          form.billingCycle || null,
          contractSignedDate:    form.contractSignedDate ? new Date(form.contractSignedDate) : null,
          paymentReceivedDate:   form.paymentReceivedDate ? new Date(form.paymentReceivedDate) : null,
          subscriptionStartedOn: form.subscriptionStartedOn ? new Date(form.subscriptionStartedOn) : null,
          anticipatedGoLiveDate: form.anticipatedGoLiveDate ? new Date(form.anticipatedGoLiveDate) : null,
          renewalDate:           new Date(form.renewalDate),
          agreementDocUrl:       form.agreementDocUrl || null,
          phSalesContact:        form.phSalesContact || null,
          csmId:                 form.primaryCsmId || null,
          customData:            '{}',
          churnRisk:             false,
        }),
      });

      const account = await res.json();
      if (!res.ok) { setError(account.error || 'Failed to create account'); setSaving(false); return; }

      // Assign CSMs
      const csmAssignments = [
        { id: form.primaryCsmId,   role: 'primary' },
        { id: form.secondaryCsmId, role: 'secondary' },
        { id: form.secondary2CsmId,   role: 'secondary2' },
      ].filter(a => a.id);

      for (const a of csmAssignments) {
        await fetch(`/api/accounts/${account.id}/assignments`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ roleType: a.role, csmId: a.id }),
        });
      }

      // Save contacts
      const contacts = [
        { type: 'primary',       name: form.primaryContactName,   email: form.primaryContactEmail,   phone: form.primaryContactPhone,   designation: form.primaryContactDesignation },
        { type: 'secondary',     name: form.secondaryContactName, email: form.secondaryContactEmail, phone: form.secondaryContactPhone },
        { type: 'hr_management', name: form.hrContactName,        email: form.hrContactEmail },
        { type: 'finance',       name: form.financeContactName,   email: form.financeContactEmail },
      ].filter(c => c.name);

      for (const c of contacts) {
        await fetch(`/api/accounts/${account.id}/contacts`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ contactType: c.type, ...c }),
        });
      }

      onSuccess();
      onClose();
    } catch (err) {
      setError('Something went wrong. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkUpload = async () => {
    if (!bulkFile) return;
    setBulkLoading(true);
    try {
      const text = await bulkFile.text();
      const lines = text.split('\n').filter(l => l.trim());
      const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
      const rows = lines.slice(1).map(line => {
        const values = line.split(',').map(v => v.trim().replace(/^"|"$/g, ''));
        return Object.fromEntries(headers.map((h, i) => [h, values[i] || '']));
      });

      const res = await fetch('/api/accounts/bulk-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('token')}`,
        },
        body: JSON.stringify({ data: rows }),
      });
      const result = await res.json();
      setBulkResults(result);
      if (result.created > 0 || result.updated > 0) onSuccess();
    } catch (err) {
      setBulkResults({ errors: ['Failed to process file'] });
    } finally {
      setBulkLoading(false);
    }
  };

  const downloadTemplate = async () => {
    const res = await fetch('/api/accounts/sample-csv', {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'accounts_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // ─── CHOOSE MODE ────────────────────────────────────────────
  if (mode === 'choose') {
    return (
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden">
          <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
            <h2 className="text-xl font-bold text-zinc-900">Add Account</h2>
            <button onClick={onClose} className="p-2 hover:bg-zinc-100 rounded-full">
              <X className="w-5 h-5 text-zinc-400" />
            </button>
          </div>
          <div className="p-8 grid gap-4">
            <button
              onClick={() => { setMode('guided'); setStep(0); }}
              className="flex items-center gap-4 p-5 rounded-2xl border-2 border-zinc-200 hover:border-zinc-900 hover:bg-zinc-50 transition-all text-left"
            >
              <div className="p-3 bg-blue-50 rounded-xl"><Building2 className="w-6 h-6 text-blue-600" /></div>
              <div>
                <div className="font-bold text-zinc-900">🧭 Guided Setup</div>
                <div className="text-sm text-zinc-500">Step-by-step form — recommended for first-time users</div>
              </div>
            </button>
            <button
              onClick={() => { setMode('quick'); setStep(0); }}
              className="flex items-center gap-4 p-5 rounded-2xl border-2 border-zinc-200 hover:border-zinc-900 hover:bg-zinc-50 transition-all text-left"
            >
              <div className="p-3 bg-green-50 rounded-xl"><User className="w-6 h-6 text-green-600" /></div>
              <div>
                <div className="font-bold text-zinc-900">📋 Quick Add</div>
                <div className="text-sm text-zinc-500">All fields in one form — for experienced users</div>
              </div>
            </button>
            <button
              onClick={() => setMode('bulk')}
              className="flex items-center gap-4 p-5 rounded-2xl border-2 border-zinc-200 hover:border-zinc-900 hover:bg-zinc-50 transition-all text-left"
            >
              <div className="p-3 bg-amber-50 rounded-xl"><Upload className="w-6 h-6 text-amber-600" /></div>
              <div>
                <div className="font-bold text-zinc-900">📤 Bulk Upload</div>
                <div className="text-sm text-zinc-500">Upload multiple accounts via CSV including CSM & contacts</div>
              </div>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ─── BULK UPLOAD ─────────────────────────────────────────────
  if (mode === 'bulk') {
    return (
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden">
          <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold text-zinc-900">Bulk Upload Accounts</h2>
              <p className="text-xs text-zinc-500 mt-0.5">Upload CSV with accounts, CSMs & customer contacts</p>
            </div>
            <button onClick={onClose} className="p-2 hover:bg-zinc-100 rounded-full">
              <X className="w-5 h-5 text-zinc-400" />
            </button>
          </div>
          <div className="p-8 space-y-5">
            <button
              onClick={downloadTemplate}
              className="w-full py-3 rounded-xl border-2 border-dashed border-zinc-300 text-sm text-zinc-600 hover:border-zinc-900 hover:text-zinc-900 transition-colors font-medium"
            >
              ⬇️ Download CSV Template (with all columns)
            </button>

            <div
              className="w-full py-8 rounded-xl border-2 border-dashed border-zinc-200 text-center cursor-pointer hover:border-zinc-400 transition-colors"
              onClick={() => document.getElementById('bulk-file-input')?.click()}
            >
              <Upload className="w-8 h-8 text-zinc-300 mx-auto mb-2" />
              <p className="text-sm text-zinc-500">
                {bulkFile ? bulkFile.name : 'Click to select your CSV file'}
              </p>
              <input
                id="bulk-file-input"
                type="file"
                accept=".csv"
                className="hidden"
                onChange={e => setBulkFile(e.target.files?.[0] || null)}
              />
            </div>

            {bulkResults && (
              <div className={`p-4 rounded-xl text-sm ${bulkResults.errors?.length > 0 ? 'bg-amber-50 border border-amber-200' : 'bg-green-50 border border-green-200'}`}>
                <p className="font-semibold text-zinc-900 mb-1">Upload Results</p>
                <p className="text-green-700">✅ Created: {bulkResults.created}</p>
                <p className="text-blue-700">🔄 Updated: {bulkResults.updated}</p>
                {bulkResults.errors?.length > 0 && (
                  <div className="mt-2">
                    <p className="text-amber-700 font-medium">⚠️ Warnings:</p>
                    {bulkResults.errors.slice(0, 5).map((e: string, i: number) => (
                      <p key={i} className="text-amber-600 text-xs">{e}</p>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => setMode('choose')}
                className="flex-1 py-3 rounded-xl border border-zinc-200 text-sm text-zinc-600 hover:bg-zinc-50"
              >
                Back
              </button>
              <button
                onClick={handleBulkUpload}
                disabled={!bulkFile || bulkLoading}
                className="flex-1 py-3 rounded-xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-700 disabled:opacity-50"
              >
                {bulkLoading ? 'Uploading...' : 'Upload CSV'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─── GUIDED / QUICK FORM ─────────────────────────────────────
  const isGuided = mode === 'guided';
  const inputCls = 'w-full px-3 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900';
  const labelCls = 'block text-xs font-medium text-zinc-700 mb-1';

  const renderStep = () => {
    // Quick mode shows all steps at once
    const show = (s: number) => !isGuided || step === s;

    return (
      <div className="space-y-4">
        {/* STEP 0 — Basic Info */}
        {show(0) && (
          <>
            {isGuided && <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide">Basic Info</p>}
            <div>
              <label className={labelCls}>Organisation Name <span className="text-red-500">*</span></label>
              <input className={inputCls} value={form.name} onChange={e => f('name', e.target.value)} placeholder="Acme Corp" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Category / Tier</label>
                <select className={inputCls} value={form.tier} onChange={e => f('tier', e.target.value)}>
                  {['Platinum', 'Gold', 'Silver', 'Bronze'].map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Status</label>
                <select className={inputCls} value={form.status} onChange={e => f('status', e.target.value)}>
                  {['Onboarding started', 'Onboarding completed', 'Live', 'Self onboarding', 'Paused', 'Churned'].map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Location</label>
                <input className={inputCls} value={form.location} onChange={e => f('location', e.target.value)} placeholder="Mumbai, India" />
              </div>
              <div>
                <label className={labelCls}>Total Employees</label>
                <input type="number" className={inputCls} value={form.employees} onChange={e => f('employees', e.target.value)} placeholder="500" />
              </div>
            </div>
            <div>
              <label className={labelCls}>Modules Purchased</label>
              <input className={inputCls} value={form.modulesPurchased} onChange={e => f('modulesPurchased', e.target.value)} placeholder="Payroll, Attendance, Leave" />
            </div>
            <div>
              <label className={labelCls}>Notes</label>
              <textarea className={inputCls} rows={2} value={form.notes} onChange={e => f('notes', e.target.value)} placeholder="Any additional notes..." />
            </div>
          </>
        )}

        {/* STEP 1 — Financials */}
        {show(1) && (
          <>
            {isGuided && <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mt-2">Financial Details</p>}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>ARR</label>
                <input type="number" className={inputCls} value={form.arr} onChange={e => f('arr', e.target.value)} placeholder="120000" />
              </div>
              <div>
                <label className={labelCls}>MRR</label>
                <input type="number" className={inputCls} value={form.mrr} onChange={e => f('mrr', e.target.value)} placeholder="10000" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Billing Cycle</label>
                <select className={inputCls} value={form.billingCycle} onChange={e => f('billingCycle', e.target.value)}>
                  <option value="">Select...</option>
                  {['Monthly', 'Quarterly', 'Half Yearly', 'Yearly'].map(b => <option key={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Subscription Renewal On <span className="text-red-500">*</span></label>
                <input type="date" className={inputCls} value={form.renewalDate} onChange={e => f('renewalDate', e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Contract Signed Date</label>
                <input type="date" className={inputCls} value={form.contractSignedDate} onChange={e => f('contractSignedDate', e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Payment Received Date</label>
                <input type="date" className={inputCls} value={form.paymentReceivedDate} onChange={e => f('paymentReceivedDate', e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Subscription Started On</label>
                <input type="date" className={inputCls} value={form.subscriptionStartedOn} onChange={e => f('subscriptionStartedOn', e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Anticipated Go Live Date</label>
                <input type="date" className={inputCls} value={form.anticipatedGoLiveDate} onChange={e => f('anticipatedGoLiveDate', e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Agreement Doc URL</label>
                <input className={inputCls} value={form.agreementDocUrl} onChange={e => f('agreementDocUrl', e.target.value)} placeholder="https://drive.google.com/..." />
              </div>
              <div>
                <label className={labelCls}>PH Sales Contact</label>
                <input className={inputCls} value={form.phSalesContact} onChange={e => f('phSalesContact', e.target.value)} placeholder="Sales rep name" />
              </div>
            </div>
          </>
        )}

        {/* STEP 2 — Assign CSM */}
        {show(2) && (
          <>
            {isGuided && <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mt-2">Assign CSM Team</p>}
            {[
              { label: 'Primary CSM', field: 'primaryCsmId' as const },
              { label: 'Secondary CSM', field: 'secondaryCsmId' as const },
              { label: 'Secondary CSA 2', field: 'secondary2CsmId' as const },
            ].map(({ label, field }) => (
              <div key={field}>
                <label className={labelCls}>{label}{field === 'primaryCsmId' && <span className="text-red-500"> *</span>}</label>
                <select className={inputCls} value={form[field]} onChange={e => f(field, e.target.value)}>
                  <option value="">Unassigned</option>
                  {csmUsers.map(u => (
                    <option key={u.id} value={u.id}>{u.name} — {u.email}</option>
                  ))}
                </select>
              </div>
            ))}
          </>
        )}

        {/* STEP 3 — Customer Contacts */}
        {show(3) && (
          <>
            {isGuided && <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mt-2">Customer Contacts (SPOC)</p>}
            {[
              { label: 'Primary Contact (SPOC)', nameField: 'primaryContactName' as const, emailField: 'primaryContactEmail' as const, phoneField: 'primaryContactPhone' as const, desigField: 'primaryContactDesignation' as const },
              { label: 'Secondary Contact', nameField: 'secondaryContactName' as const, emailField: 'secondaryContactEmail' as const, phoneField: 'secondaryContactPhone' as const },
              { label: 'HR Contact', nameField: 'hrContactName' as const, emailField: 'hrContactEmail' as const },
              { label: 'Finance Contact', nameField: 'financeContactName' as const, emailField: 'financeContactEmail' as const },
            ].map(({ label, nameField, emailField, phoneField, desigField }) => (
              <div key={nameField} className="p-3 bg-zinc-50 rounded-xl space-y-2">
                <p className="text-xs font-semibold text-zinc-600">{label}</p>
                <div className="grid grid-cols-2 gap-2">
                  <input className={inputCls} placeholder="Full Name" value={form[nameField]} onChange={e => f(nameField, e.target.value)} />
                  <input className={inputCls} placeholder="Email" value={form[emailField]} onChange={e => f(emailField, e.target.value)} />
                  {phoneField && <input className={inputCls} placeholder="Phone" value={form[phoneField]} onChange={e => f(phoneField, e.target.value)} />}
                  {desigField && <input className={inputCls} placeholder="Designation" value={form[desigField]} onChange={e => f(desigField, e.target.value)} />}
                </div>
              </div>
            ))}
          </>
        )}

        {/* STEP 4 — Review */}
        {show(4) && isGuided && (
          <div className="space-y-2 text-sm">
            <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide">Review & Confirm</p>
            {[
              ['Organisation', form.name],
              ['Tier', form.tier],
              ['Status', form.status],
              ['ARR', form.arr ? `$${Number(form.arr).toLocaleString()}` : '—'],
              ['Renewal Date', form.renewalDate || '—'],
              ['Primary CSM', csmUsers.find(u => u.id === form.primaryCsmId)?.name || 'Unassigned'],
              ['Primary Contact', form.primaryContactName || '—'],
            ].map(([label, val]) => (
              <div key={label} className="flex justify-between py-1.5 border-b border-zinc-100">
                <span className="text-zinc-500">{label}</span>
                <span className="font-medium text-zinc-900">{val}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl w-full max-w-xl shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-8 py-5 border-b border-zinc-100 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-xl font-bold text-zinc-900">
              {isGuided ? `${STEPS[step]} (${step + 1}/${STEPS.length})` : 'Quick Add Account'}
            </h2>
            {isGuided && (
              <div className="flex gap-1 mt-2">
                {STEPS.map((_, i) => (
                  <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${i <= step ? 'bg-zinc-900' : 'bg-zinc-200'}`} />
                ))}
              </div>
            )}
          </div>
          <button onClick={onClose} className="p-2 hover:bg-zinc-100 rounded-full">
            <X className="w-5 h-5 text-zinc-400" />
          </button>
        </div>

        {/* Body */}
        <div className="px-8 py-5 overflow-y-auto flex-1">
          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-600 text-sm">{error}</div>
          )}
          {renderStep()}
        </div>

        {/* Footer */}
        <div className="px-8 py-5 border-t border-zinc-100 flex gap-3 shrink-0">
          <button
            onClick={() => isGuided && step > 0 ? setStep(s => s - 1) : setMode('choose')}
            className="flex items-center gap-1 px-4 py-2.5 rounded-xl border border-zinc-200 text-sm text-zinc-600 hover:bg-zinc-50"
          >
            <ChevronLeft className="w-4 h-4" /> {isGuided && step > 0 ? 'Back' : 'Cancel'}
          </button>

          {isGuided && step < STEPS.length - 1 ? (
            <button
              onClick={() => { if (validateStep()) setStep(s => s + 1); }}
              className="flex-1 flex items-center justify-center gap-1 py-2.5 rounded-xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-700"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-700 disabled:opacity-50"
            >
              {saving ? 'Creating...' : '✅ Create Account'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
