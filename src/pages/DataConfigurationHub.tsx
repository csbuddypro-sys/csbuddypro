import { useEffect, useMemo, useState } from 'react';
import { Database, FileText, FolderTree, RefreshCw } from 'lucide-react';
import AdminFieldConfig from './AdminFieldConfig';
import MasterDataManagement from './MasterDataManagement';

const CATEGORY_TYPE_KEYS = ['kb.category', 'kb.subcategory', 'kb.section', 'kb.tag', 'account.category', 'account.subcategory'];

function CategoryTagManagement() {
  const [values, setValues] = useState<any[]>([]);
  const [types, setTypes] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');

  const load = async () => {
    const [typeRes, valueRes] = await Promise.all([fetch('/api/master-data/types'), fetch('/api/master-data/values')]);
    const [typeData, valueData] = await Promise.all([typeRes.json(), valueRes.json()]);
    setTypes(Array.isArray(typeData) ? typeData : []);
    setValues(Array.isArray(valueData) ? valueData : []);
  };

  useEffect(() => { load(); }, []);

  const filteredValues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return values
      .filter((value) => CATEGORY_TYPE_KEYS.includes(value.dropdownTypeKey))
      .filter((value) => !q || `${value.name} ${value.dropdownTypeName} ${value.parentName || ''}`.toLowerCase().includes(q));
  }, [values, search]);

  const grouped = useMemo(() => CATEGORY_TYPE_KEYS.map((key) => ({
    key,
    type: types.find((type) => type.key === key),
    values: filteredValues.filter((value) => value.dropdownTypeKey === key),
  })), [filteredValues, types]);

  const seedDefaults = async () => {
    const res = await fetch('/api/master-data/seed', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setMessage(res.ok ? `Defaults synced. Values created: ${data.valuesCreated || 0}` : data?.error || 'Failed to sync defaults');
    load();
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-zinc-900"><FolderTree className="h-5 w-5 text-primary" /> Category & Tag Management</h2>
            <p className="mt-1 text-sm text-zinc-500">Knowledge Base and account segmentation categories, subcategories, sections, and tags all come from centralized dropdown values.</p>
          </div>
          <button onClick={seedDefaults} className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-bold text-white"><RefreshCw className="h-4 w-4" /> Sync Defaults</button>
        </div>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search categories, subcategories, sections, or tags" className="mt-4 w-full rounded-xl border border-zinc-200 px-4 py-2 text-sm" />
        {message && <p className="mt-3 rounded-xl bg-zinc-50 p-3 text-sm text-zinc-600">{message}</p>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {grouped.map((group) => (
          <section key={group.key} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-zinc-900">{group.type?.name || group.key}</h3>
                <p className="text-xs text-zinc-500">Used in: {group.type?.module || group.key.split('.')[0]}</p>
              </div>
              <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-bold text-primary">{group.values.length}</span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {group.values.length === 0 && <p className="text-sm text-zinc-500">No values yet. Use the Dropdowns tab to add values.</p>}
              {group.values.map((value) => (
                <span key={value.id} className={`rounded-full border px-3 py-1 text-xs font-semibold ${value.active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-zinc-200 bg-zinc-50 text-zinc-500'}`}>
                  {value.name}{value.parentName ? ` · ${value.parentName}` : ''}
                </span>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export default function DataConfigurationHub() {
  const [tab, setTab] = useState<'fields' | 'dropdowns' | 'categories'>('fields');
  const tabs = [
    { id: 'fields', label: 'Fields', icon: FileText, description: 'Accounts, Contacts, and Knowledge Base field definitions.' },
    { id: 'dropdowns', label: 'Dropdowns', icon: Database, description: 'Single source of truth for dropdown values.' },
    { id: 'categories', label: 'Categories & Tags', icon: FolderTree, description: 'KB and segmentation taxonomy.' },
  ] as const;

  return (
    <div className="space-y-6 pb-12">
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Admin Panel → Data Configuration</p>
        <h1 className="text-3xl font-bold text-zinc-900">Data Configuration Hub</h1>
        <p className="mt-1 max-w-3xl text-sm text-zinc-500">Manage fields, dropdowns, categories, subcategories, sections, and tags from one place. Legacy Field Configuration and Dropdown Management routes remain available and point here for compatibility.</p>
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {tabs.map((item) => (
            <button key={item.id} onClick={() => setTab(item.id)} className={`rounded-2xl border p-4 text-left transition ${tab === item.id ? 'border-primary bg-primary/5 text-primary' : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-white'}`}>
              <item.icon className="mb-3 h-5 w-5" />
              <p className="font-bold">{item.label}</p>
              <p className="mt-1 text-xs opacity-75">{item.description}</p>
            </button>
          ))}
        </div>
      </div>

      {tab === 'fields' && <AdminFieldConfig />}
      {tab === 'dropdowns' && <MasterDataManagement />}
      {tab === 'categories' && <CategoryTagManagement />}
    </div>
  );
}
