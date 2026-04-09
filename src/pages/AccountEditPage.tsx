import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

export default function AccountEditPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [account, setAccount] = useState<any>(null);
  const [fieldConfig, setFieldConfig] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      const [accRes, fieldsRes] = await Promise.all([
        fetch(`/api/accounts/${id}`),
        fetch('/api/admin/field-config'),
      ]);
      const accData = await accRes.json();
      const fieldData = await fieldsRes.json();
      if (!accRes.ok) return setError(accData?.error || 'Failed to load account');
      setAccount({ ...accData, customData: accData.customData || {} });
      setFieldConfig(Array.isArray(fieldData) ? fieldData.filter((f) => f.isActive) : []);
    };
    load();
  }, [id]);

  const customFields = useMemo(
    () => fieldConfig.filter((f) => f.isCustom && f.isActive),
    [fieldConfig],
  );

  const updateField = (field: any, value: any) => {
    if (!account) return;
    if (field.isCustom) {
      setAccount({ ...account, customData: { ...(account.customData || {}), [field.fieldKey]: value } });
    } else {
      setAccount({ ...account, [field.fieldKey]: value });
    }
  };

  const updateAccountValue = (fieldKey: string, value: string) => {
    setAccount((prev: any) => ({ ...prev, [fieldKey]: value }));
  };

  const sectionClassName = 'bg-white rounded-xl border border-zinc-200 shadow-sm p-6 space-y-5';
  const labelClassName = 'space-y-2';
  const inputClassName = 'w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/40';
  const labelTextClassName = 'text-xs font-semibold uppercase tracking-wide text-zinc-500';

  const onSave = async () => {
    setSaving(true);
    setError('');
    const res = await fetch(`/api/accounts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(account),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(data?.error || 'Failed to save account');
    navigate(`/accounts/${id}`);
  };

  if (!account) return <div className="p-6 text-zinc-500">Loading account editor...</div>;

  return (
    <div className="space-y-6 pb-16">
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-zinc-200 px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">Edit Account</h1>
          <p className="text-sm text-zinc-500">Update account details, financials, lifecycle milestones, and adoption signals.</p>
        </div>
        <div className="flex gap-2">
          <Link to={`/accounts/${id}`} className="px-4 py-2 border border-zinc-200 rounded-xl bg-white text-sm font-medium hover:bg-zinc-50">Cancel</Link>
          <button onClick={onSave} disabled={saving} className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-50">{saving ? 'Saving...' : 'Save'}</button>
        </div>
      </div>

      <div className="px-6 space-y-6">
        {error && <div className="p-3 text-sm rounded-xl border border-rose-200 bg-rose-50 text-rose-700">{error}</div>}

        <section className={sectionClassName}>
          <div>
            <h2 className="text-lg font-semibold text-zinc-900">Basic Information</h2>
            <p className="text-sm text-zinc-500 mt-1">Core account profile details for reporting and segmenting.</p>
          </div>
          <div className="grid md:grid-cols-2 gap-5">
            <label className={labelClassName}>
              <span className={labelTextClassName}>Account Name</span>
              <input value={account.name || ''} onChange={(e) => updateAccountValue('name', e.target.value)} className={inputClassName} />
            </label>
            <label className={labelClassName}>
              <span className={labelTextClassName}>Status</span>
              <input value={account.status || ''} onChange={(e) => updateAccountValue('status', e.target.value)} className={inputClassName} />
            </label>
            <label className={labelClassName}>
              <span className={labelTextClassName}>Tier</span>
              <input value={account.tier || ''} onChange={(e) => updateAccountValue('tier', e.target.value)} className={inputClassName} />
            </label>
          </div>
        </section>

        <section className={sectionClassName}>
          <div>
            <h2 className="text-lg font-semibold text-zinc-900">Financials</h2>
            <p className="text-sm text-zinc-500 mt-1">Keep commercial values up to date for renewals and expansion planning.</p>
          </div>
          <div className="grid md:grid-cols-2 gap-5">
            <label className={labelClassName}>
              <span className={labelTextClassName}>ARR</span>
              <input type="number" value={account.arr ?? 0} onChange={(e) => updateAccountValue('arr', e.target.value)} className={inputClassName} />
            </label>
            <label className={labelClassName}>
              <span className={labelTextClassName}>MRR</span>
              <input type="number" value={account.mrr ?? 0} onChange={(e) => updateAccountValue('mrr', e.target.value)} className={inputClassName} />
            </label>
          </div>
        </section>

        <section className={sectionClassName}>
          <div>
            <h2 className="text-lg font-semibold text-zinc-900">Lifecycle Dates</h2>
            <p className="text-sm text-zinc-500 mt-1">Track important contract and onboarding milestones.</p>
          </div>
          <div className="grid md:grid-cols-2 gap-5">
            <label className={labelClassName}>
              <span className={labelTextClassName}>Renewal Date</span>
              <input type="date" value={account.renewalDate ? String(account.renewalDate).split('T')[0] : ''} onChange={(e) => updateAccountValue('renewalDate', e.target.value)} className={inputClassName} />
            </label>
            <label className={labelClassName}>
              <span className={labelTextClassName}>Contract Signed Date</span>
              <input type="date" value={account.contractSignedDate ? String(account.contractSignedDate).split('T')[0] : ''} onChange={(e) => updateAccountValue('contractSignedDate', e.target.value)} className={inputClassName} />
            </label>
            <label className={labelClassName}>
              <span className={labelTextClassName}>Go Live Date</span>
              <input type="date" value={account.subscriptionStartedOn ? String(account.subscriptionStartedOn).split('T')[0] : ''} onChange={(e) => updateAccountValue('subscriptionStartedOn', e.target.value)} className={inputClassName} />
            </label>
          </div>
        </section>

        <section className={sectionClassName}>
          <div>
            <h2 className="text-lg font-semibold text-zinc-900">Modules</h2>
            <p className="text-sm text-zinc-500 mt-1">Capture adoption context to support proactive success plans.</p>
          </div>
          <div className="grid md:grid-cols-2 gap-5">
            <label className={labelClassName}>
              <span className={labelTextClassName}>Modules Purchased</span>
              <input value={account.modulesPurchased || ''} onChange={(e) => updateAccountValue('modulesPurchased', e.target.value)} className={inputClassName} />
            </label>
            <label className={labelClassName}>
              <span className={labelTextClassName}>Modules Not Adopted</span>
              <input value={account.modulesNotAdopted || ''} onChange={(e) => updateAccountValue('modulesNotAdopted', e.target.value)} className={inputClassName} />
            </label>
            <label className={`${labelClassName} md:col-span-2`}>
              <span className={labelTextClassName}>Reason</span>
              <textarea value={account.modulesNotAdoptedReason || ''} onChange={(e) => updateAccountValue('modulesNotAdoptedReason', e.target.value)} className={`${inputClassName} min-h-24`} />
            </label>
          </div>
        </section>

        <section className={sectionClassName}>
          <div>
            <h2 className="text-lg font-semibold text-zinc-900">Custom Fields</h2>
            <p className="text-sm text-zinc-500 mt-1">Dynamic fields from admin configuration appear here.</p>
          </div>
          <div className="grid md:grid-cols-2 gap-5">
            {customFields.length === 0 && (
              <p className="text-sm text-zinc-500">No custom fields configured yet.</p>
            )}
            {customFields.map((field) => {
              const value = account.customData?.[field.fieldKey] ?? '';
              return (
                <label key={field.id || field.fieldKey} className={labelClassName}>
                  <span className={labelTextClassName}>{field.fieldLabel || field.fieldKey}</span>
                  <input
                    value={String(value ?? '')}
                    onChange={(e) => updateField(field, e.target.value)}
                    className={inputClassName}
                  />
                </label>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
