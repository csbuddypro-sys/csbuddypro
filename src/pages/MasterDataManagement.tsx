import { useEffect, useMemo, useState } from 'react';
import { Database, Plus, RefreshCw, Settings2, Trash2 } from 'lucide-react';

export default function MasterDataManagement() {
  const [types, setTypes] = useState<any[]>([]);
  const [values, setValues] = useState<any[]>([]);
  const [selectedTypeKey, setSelectedTypeKey] = useState('account.lifecycle_stage');
  const [newType, setNewType] = useState({ key: '', name: '', module: 'accounts', description: '' });
  const [newValue, setNewValue] = useState({ name: '', description: '', parentId: '', sortOrder: 0 });
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const selectedType = useMemo(() => types.find((type) => type.key === selectedTypeKey), [types, selectedTypeKey]);
  const moduleGroups = useMemo(() => Array.from(new Set(types.map((type) => type.module))).sort(), [types]);
  const selectedValues = useMemo(() => values.filter((value) => value.dropdownTypeKey === selectedTypeKey), [values, selectedTypeKey]);
  const parentCandidates = useMemo(() => {
    if (!selectedTypeKey.includes('subcategory') && !selectedTypeKey.includes('section')) return [];
    const parentKey = selectedTypeKey.replace('subcategory', 'category').replace('section', 'subcategory');
    return values.filter((value) => value.dropdownTypeKey === parentKey && value.active !== false);
  }, [selectedTypeKey, values]);

  const load = async () => {
    setLoading(true);
    try {
      const [typeRes, valueRes] = await Promise.all([
        fetch('/api/master-data/types'),
        fetch('/api/master-data/values'),
      ]);
      const typeData = await typeRes.json();
      const valueData = await valueRes.json();
      if (!typeRes.ok) throw new Error(typeData?.error || 'Failed to load master data types');
      if (!valueRes.ok) throw new Error(valueData?.error || 'Failed to load master data values');
      setTypes(Array.isArray(typeData) ? typeData : []);
      setValues(Array.isArray(valueData) ? valueData : []);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Unable to load master data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const seedDefaults = async () => {
    const res = await fetch('/api/master-data/seed', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to seed defaults');
    setMessage(`Seeded defaults. Values created: ${data.valuesCreated || 0}`);
    load();
  };

  const createType = async () => {
    if (!newType.key || !newType.name || !newType.module) return setError('Type key, name, and module are required.');
    const res = await fetch('/api/master-data/types', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newType),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to create dropdown type');
    setNewType({ key: '', name: '', module: 'accounts', description: '' });
    setSelectedTypeKey(data.key);
    setMessage('Dropdown type created.');
    load();
  };

  const createValue = async () => {
    if (!selectedType || !newValue.name.trim()) return setError('Select a type and enter a value name.');
    const res = await fetch('/api/master-data/values', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...newValue, typeKey: selectedType.key, parentId: newValue.parentId || null }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error || 'Failed to create dropdown value');
    setNewValue({ name: '', description: '', parentId: '', sortOrder: 0 });
    setMessage('Dropdown value created.');
    load();
  };

  const toggleValue = async (value: any) => {
    if (String(value.id).startsWith('seed-')) {
      setError('Seed defaults before editing starter dropdown values.');
      return;
    }
    const res = await fetch(`/api/master-data/values/${value.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !value.active }),
    });
    if (!res.ok) return setError('Failed to update dropdown value');
    load();
  };

  const deleteValue = async (value: any) => {
    if (String(value.id).startsWith('seed-')) {
      setError('Seed defaults before deactivating starter dropdown values.');
      return;
    }
    if (!confirm(`Deactivate ${value.name}?`)) return;
    const res = await fetch(`/api/master-data/values/${value.id}`, { method: 'DELETE' });
    if (!res.ok) return setError('Failed to deactivate dropdown value');
    load();
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Admin Panel → Data Configuration</p>
          <h1 className="text-3xl font-bold text-zinc-900">Dropdown Management</h1>
          <p className="mt-1 max-w-3xl text-sm text-zinc-500">
            Manage one centralized dropdown source for Accounts, Knowledge Base, Onboarding, Renewals, Reports, Automations, and future modules.
          </p>
        </div>
        <button onClick={seedDefaults} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 text-sm font-bold text-white hover:bg-zinc-800">
          <RefreshCw className="h-4 w-4" /> Seed Defaults
        </button>
      </div>

      {message && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      <div className="grid gap-6 xl:grid-cols-[320px_1fr_360px]">
        <aside className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900"><Database className="h-4 w-4 text-primary" /> Dropdown Types</h2>
          {loading ? <p className="mt-4 text-sm text-zinc-500">Loading…</p> : (
            <div className="mt-4 space-y-4">
              {moduleGroups.map((module) => (
                <div key={module}>
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">{module}</p>
                  <div className="space-y-1">
                    {types.filter((type) => type.module === module).map((type) => (
                      <button key={type.key} onClick={() => setSelectedTypeKey(type.key)} className={`block w-full rounded-xl px-3 py-2 text-left text-sm font-semibold ${selectedTypeKey === type.key ? 'bg-primary/10 text-primary' : 'text-zinc-600 hover:bg-zinc-50'}`}>
                        {type.name}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>

        <main className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
          <div className="border-b border-zinc-100 p-5">
            <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900"><Settings2 className="h-5 w-5 text-primary" /> {selectedType?.name || 'Select a type'}</h2>
            <p className="text-xs text-zinc-500">{selectedType?.description}</p>
          </div>
          <div className="divide-y divide-zinc-100">
            {selectedValues.length === 0 ? <p className="p-8 text-center text-sm text-zinc-500">No values yet.</p> : selectedValues.map((value) => (
              <div key={value.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-zinc-900">{value.name}</p>
                    {value.parentName && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-500">Parent: {value.parentName}</span>}
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${value.active ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-500'}`}>{value.active ? 'active' : 'inactive'}</span>
                  </div>
                  {value.description && <p className="mt-1 text-xs text-zinc-500">{value.description}</p>}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => toggleValue(value)} className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-bold hover:bg-zinc-50">{value.active ? 'Disable' : 'Enable'}</button>
                  <button onClick={() => deleteValue(value)} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
        </main>

        <aside className="space-y-4">
          <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900"><Plus className="h-5 w-5 text-primary" /> Add Value</h2>
            <div className="mt-4 space-y-3">
              {parentCandidates.length > 0 && (
                <select value={newValue.parentId} onChange={(e) => setNewValue({ ...newValue, parentId: e.target.value })} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm">
                  <option value="">No parent</option>
                  {parentCandidates.map((parent) => <option key={parent.id} value={parent.id}>{parent.name}</option>)}
                </select>
              )}
              <input value={newValue.name} onChange={(e) => setNewValue({ ...newValue, name: e.target.value })} placeholder="Value name" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <textarea value={newValue.description} onChange={(e) => setNewValue({ ...newValue, description: e.target.value })} placeholder="Description" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <input type="number" value={newValue.sortOrder} onChange={(e) => setNewValue({ ...newValue, sortOrder: Number(e.target.value) })} placeholder="Sort order" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <button onClick={createValue} className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white">Create Value</button>
            </div>
          </section>

          <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-bold text-zinc-900">Create New Type</h2>
            <div className="mt-4 space-y-3">
              <input value={newType.key} onChange={(e) => setNewType({ ...newType, key: e.target.value })} placeholder="account.custom_field" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <input value={newType.name} onChange={(e) => setNewType({ ...newType, name: e.target.value })} placeholder="Display name" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <input value={newType.module} onChange={(e) => setNewType({ ...newType, module: e.target.value })} placeholder="module" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <textarea value={newType.description} onChange={(e) => setNewType({ ...newType, description: e.target.value })} placeholder="Description" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <button onClick={createType} className="w-full rounded-xl border border-zinc-200 px-4 py-3 text-sm font-bold hover:bg-zinc-50">Create Type</button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
