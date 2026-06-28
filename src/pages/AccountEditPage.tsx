import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DEFAULT_STATUS_FRAMEWORK } from '../platform/statusFramework';

type FieldDef = {
  fieldKey: string;
  fieldLabel: string;
  fieldType: 'text' | 'number' | 'date' | 'url' | 'textarea';
  isCustom?: boolean;
};
const TIER_OPTIONS = ['bronze', 'silver', 'gold', 'platinum'];
const EXPANSION_STATUS_OPTIONS = ['no opportunity', 'identified', 'pitching', 'negotiation', 'closed won', 'closed lost'];
const EXPANSION_TYPE_OPTIONS = ['upsell', 'cross-sell'];
const BILLING_CYCLE_OPTIONS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'half_yearly', label: 'Half-Yearly' },
  { value: 'annually', label: 'Annually' },
];

const DEFAULT_SECTION_FIELDS: Array<{ section: string; fields: FieldDef[] }> = [
  {
    section: 'Basic Info',
    fields: [
      { fieldKey: 'name', fieldLabel: 'Account Name', fieldType: 'text' },
      { fieldKey: 'status', fieldLabel: 'Lifecycle Stage', fieldType: 'text' },
      { fieldKey: 'onboardingStage', fieldLabel: 'Onboarding Status', fieldType: 'text' },
      { fieldKey: 'riskStatus', fieldLabel: 'Health Status', fieldType: 'text' },
      { fieldKey: 'tier', fieldLabel: 'Tier', fieldType: 'text' },
      { fieldKey: 'health', fieldLabel: 'Health', fieldType: 'number' },
      { fieldKey: 'location', fieldLabel: 'Location', fieldType: 'text' },
      { fieldKey: 'employees', fieldLabel: 'Employees', fieldType: 'number' },
    ],
  },
  {
    section: 'Financials',
    fields: [
      { fieldKey: 'arr', fieldLabel: 'ARR', fieldType: 'number' },
      { fieldKey: 'mrr', fieldLabel: 'MRR', fieldType: 'number' },
      { fieldKey: 'billingCycle', fieldLabel: 'Billing Cycle', fieldType: 'text' },
    ],
  },
  {
    section: 'Lifecycle Dates',
    fields: [
      { fieldKey: 'contractSignedDate', fieldLabel: 'Contract Signed Date', fieldType: 'date' },
      { fieldKey: 'paymentReceivedDate', fieldLabel: 'Payment Received Date', fieldType: 'date' },
      { fieldKey: 'subscriptionStartedOn', fieldLabel: 'Subscription Start', fieldType: 'date' },
      { fieldKey: 'anticipatedGoLiveDate', fieldLabel: 'Go Live Date', fieldType: 'date' },
      { fieldKey: 'renewalDate', fieldLabel: 'Renewal Date', fieldType: 'date' },
    ],
  },
  {
    section: 'Modules',
    fields: [
      { fieldKey: 'modulesPurchased', fieldLabel: 'Purchased', fieldType: 'text' },
      { fieldKey: 'modulesNotAdopted', fieldLabel: 'Not Adopted', fieldType: 'text' },
      { fieldKey: 'modulesNotAdoptedReason', fieldLabel: 'Reason', fieldType: 'textarea' },
    ],
  },
  {
    section: 'Additional Info',
    fields: [
      { fieldKey: 'agreementDocUrl', fieldLabel: 'Agreement URL', fieldType: 'url' },
      { fieldKey: 'phSalesContact', fieldLabel: 'PH Sales Contact', fieldType: 'text' },
      { fieldKey: 'expansionStatus', fieldLabel: 'Expansion Status', fieldType: 'text' },
      { fieldKey: 'expansionType', fieldLabel: 'Expansion Type', fieldType: 'text' },
      { fieldKey: 'notes', fieldLabel: 'Notes', fieldType: 'textarea' },
    ],
  },
];

export default function AccountEditPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [account, setAccount] = useState<any>(null);
  const [fieldConfig, setFieldConfig] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [statusFramework, setStatusFramework] = useState(DEFAULT_STATUS_FRAMEWORK);

  useEffect(() => {
    const load = async () => {
      const [accRes, fieldsRes, statusRes] = await Promise.all([
        fetch(`/api/accounts/${id}`),
        fetch('/api/admin/field-config'),
        fetch('/api/status-framework'),
      ]);
      const accData = await accRes.json();
      const fieldData = await fieldsRes.json();
      const statusData = await statusRes.json().catch(() => null);
      if (!accRes.ok) return setError(accData?.error || 'Failed to load account');
      const resolvedCustomData = typeof accData?.customData === 'string'
        ? JSON.parse(accData.customData || '{}')
        : (accData?.customData || {});
      setAccount({ ...accData, customData: resolvedCustomData });
      setFieldConfig(Array.isArray(fieldData) ? fieldData.filter((f) => f.isActive) : []);
      if (statusData?.lifecycleStages && statusData?.healthStatuses && statusData?.onboardingStatuses) {
        setStatusFramework(statusData);
      }
    };
    load();
  }, [id]);

  const customFields = useMemo(
    () => fieldConfig.filter((f) => f.isCustom && f.isActive).map((f) => ({
      fieldKey: f.fieldKey,
      fieldLabel: f.fieldLabel || f.fieldKey,
      fieldType: (f.fieldType === 'number' || f.fieldType === 'date' || f.fieldType === 'url') ? f.fieldType : 'text',
      isCustom: true,
    } as FieldDef)),
    [fieldConfig],
  );

  const updateValue = (field: FieldDef, value: any) => {
    if (!account) return;
    if (field.isCustom) {
      setAccount((prev: any) => ({ ...prev, customData: { ...(prev.customData || {}), [field.fieldKey]: value } }));
      return;
    }
    if (field.fieldKey === 'status' || field.fieldKey === 'lifecycleStage') {
      setAccount((prev: any) => ({ ...prev, status: value, lifecycleStage: value }));
      return;
    }
    setAccount((prev: any) => ({ ...prev, [field.fieldKey]: value }));
  };

  const getValue = (field: FieldDef) => {
    const raw = field.isCustom ? account?.customData?.[field.fieldKey] : account?.[field.fieldKey];
    if (field.fieldType === 'date') return raw ? String(raw).split('T')[0] : '';
    return raw ?? '';
  };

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

  const sectionClassName = 'bg-white rounded-xl border border-zinc-200 shadow-sm p-6 space-y-5';
  const labelClassName = 'space-y-2';
  const inputClassName = 'w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/40';
  const labelTextClassName = 'text-xs font-semibold uppercase tracking-wide text-zinc-500';

  if (!account) return <div className="p-6 text-zinc-500">Loading account editor...</div>;

  const renderInput = (field: FieldDef) => {
    const value = getValue(field);
    if (field.fieldKey === 'status') {
      return (
        <select value={String(value)} onChange={(e) => updateValue(field, e.target.value)} className={inputClassName}>
          {statusFramework.lifecycleStages.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
        </select>
      );
    }
    if (field.fieldKey === 'onboardingStage') {
      return (
        <select value={String(value)} onChange={(e) => updateValue(field, e.target.value)} className={inputClassName}>
          {statusFramework.onboardingStatuses.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      );
    }
    if (field.fieldKey === 'riskStatus') {
      return (
        <select value={String(value)} onChange={(e) => updateValue(field, e.target.value)} className={inputClassName}>
          {statusFramework.healthStatuses.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      );
    }
    if (field.fieldKey === 'tier') {
      return (
        <select value={String(value)} onChange={(e) => updateValue(field, e.target.value)} className={inputClassName}>
          {TIER_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      );
    }
    if (field.fieldKey === 'expansionStatus') {
      return (
        <select value={String(value)} onChange={(e) => updateValue(field, e.target.value)} className={inputClassName}>
          {EXPANSION_STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      );
    }
    if (field.fieldKey === 'expansionType') {
      return (
        <select value={String(value)} onChange={(e) => updateValue(field, e.target.value)} className={inputClassName}>
          <option value="">none</option>
          {EXPANSION_TYPE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      );
    }
    if (field.fieldKey === 'health') {
      return (
        <input
          type="number"
          value={String(value)}
          disabled
          className={`${inputClassName} bg-zinc-100 text-zinc-500 cursor-not-allowed`}
        />
      );
    }
    if (field.fieldKey === 'billingCycle') {
      return (
        <select value={String(value)} onChange={(e) => updateValue(field, e.target.value)} className={inputClassName}>
          <option value="">none</option>
          {BILLING_CYCLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      );
    }
    if (field.fieldType === 'textarea') {
      return (
        <textarea
          value={String(value)}
          onChange={(e) => updateValue(field, e.target.value)}
          className={`${inputClassName} min-h-24`}
        />
      );
    }
    return (
      <input
        type={field.fieldType}
        value={String(value)}
        onChange={(e) => updateValue(field, field.fieldType === 'number' ? Number(e.target.value) : e.target.value)}
        className={inputClassName}
      />
    );
  };

  return (
    <div className="space-y-6 pb-16">
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-zinc-200 px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">Edit Account</h1>
          <p className="text-sm text-zinc-500">Complete account profile editor with standard and custom fields.</p>
        </div>
        <div className="flex gap-2">
          <Link to={`/accounts/${id}`} className="px-4 py-2 border border-zinc-200 rounded-xl bg-white text-sm font-medium hover:bg-zinc-50">Cancel</Link>
          <button onClick={onSave} disabled={saving} className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-50">{saving ? 'Saving...' : 'Save'}</button>
        </div>
      </div>

      <div className="px-6 space-y-6">
        {error && <div className="p-3 text-sm rounded-xl border border-rose-200 bg-rose-50 text-rose-700">{error}</div>}

        {DEFAULT_SECTION_FIELDS.map(({ section, fields }) => (
          <section key={section} className={sectionClassName}>
            <h2 className="text-lg font-semibold text-zinc-900">{section}</h2>
            <div className="grid md:grid-cols-2 gap-5">
              {fields.map((field) => (
                <label key={field.fieldKey} className={`${labelClassName} ${field.fieldType === 'textarea' ? 'md:col-span-2' : ''}`}>
                  <span className={labelTextClassName}>{field.fieldLabel}</span>
                  {renderInput(field)}
                </label>
              ))}
            </div>
          </section>
        ))}

        <section className={sectionClassName}>
          <h2 className="text-lg font-semibold text-zinc-900">Custom Fields</h2>
          <div className="grid md:grid-cols-2 gap-5">
            {customFields.length === 0 && <p className="text-sm text-zinc-500">No custom fields configured yet.</p>}
            {customFields.map((field) => (
              <label key={field.fieldKey} className={labelClassName}>
                <span className={labelTextClassName}>{field.fieldLabel}</span>
                {renderInput(field)}
              </label>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
