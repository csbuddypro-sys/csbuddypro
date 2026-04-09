import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

const SECTION_ORDER = ['Basic Info', 'Financials', 'Dates', 'Modules', 'Custom Fields'];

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

  const groupedFields = useMemo(() => {
    const groups: Record<string, any[]> = {};
    fieldConfig.forEach((f) => {
      const section = f.isCustom ? 'Custom Fields' : (f.sectionLabel || f.section || 'Basic Info');
      if (!groups[section]) groups[section] = [];
      groups[section].push(f);
    });
    return groups;
  }, [fieldConfig]);

  const updateField = (field: any, value: any) => {
    if (!account) return;
    if (field.isCustom) {
      setAccount({ ...account, customData: { ...(account.customData || {}), [field.fieldKey]: value } });
    } else {
      setAccount({ ...account, [field.fieldKey]: value });
    }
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

  if (!account) return <div className="p-6 text-zinc-500">Loading account form...</div>;

  return (
    <div className="space-y-6 pb-16">
      <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-zinc-200 p-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">Edit Account</h1>
          <p className="text-sm text-zinc-500">Full-page editor with all dynamic fields.</p>
        </div>
        <div className="flex gap-2">
          <Link to={`/accounts/${id}`} className="px-4 py-2 border border-zinc-200 rounded-lg bg-white">Cancel</Link>
          <button onClick={onSave} disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-white disabled:opacity-50">{saving ? 'Saving...' : 'Save'}</button>
        </div>
      </div>

      {error && <div className="mx-4 p-3 text-sm rounded border border-rose-200 bg-rose-50 text-rose-700">{error}</div>}

      {SECTION_ORDER.filter((s) => groupedFields[s]?.length).map((section) => (
        <div key={section} className="mx-4 bg-white rounded-2xl border border-zinc-200 shadow-sm p-5 space-y-4">
          <h2 className="text-lg font-semibold text-zinc-900">{section}</h2>
          <div className="grid md:grid-cols-2 gap-4">
            {groupedFields[section].map((field) => {
              const value = field.isCustom ? account.customData?.[field.fieldKey] ?? '' : account[field.fieldKey] ?? '';
              return (
                <label key={field.id || field.fieldKey} className="space-y-1 text-sm">
                  <span className="text-zinc-600">{field.fieldLabel || field.fieldKey}</span>
                  <input
                    value={String(value ?? '')}
                    onChange={(e) => updateField(field, e.target.value)}
                    className="w-full px-3 py-2 border border-zinc-200 rounded-lg"
                  />
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
