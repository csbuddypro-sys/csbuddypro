import { useEffect, useState } from 'react';
import { FileText, FolderTree, Plus, Trash2 } from 'lucide-react';
import AdminFieldConfig from './AdminFieldConfig';

type KbConfig = { categories: string[]; subcategories: string[]; sections: string[]; tags: string[] };
const emptyConfig: KbConfig = { categories: [], subcategories: [], sections: [], tags: [] };

function uniqueList(items: string[]) {
  const seen = new Set<string>();
  return items.map((item) => item.trim()).filter((item) => {
    const key = item.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function KnowledgeBaseConfiguration() {
  const [config, setConfig] = useState<KbConfig>(emptyConfig);
  const [draft, setDraft] = useState<Record<keyof KbConfig, string>>({ categories: '', subcategories: '', sections: '', tags: '' });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const res = await fetch('/api/knowledge-base/config');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Unable to load Knowledge Base configuration');
      setConfig({ ...emptyConfig, ...data });
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Unable to load Knowledge Base configuration');
    }
  };

  useEffect(() => { load(); }, []);

  const saveConfig = async (next: KbConfig) => {
    const res = await fetch('/api/knowledge-base/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error || 'Unable to save Knowledge Base configuration');
      return;
    }
    setConfig({ ...emptyConfig, ...data });
    setMessage('Knowledge Base configuration saved.');
    setError('');
  };

  const addItem = async (key: keyof KbConfig) => {
    const value = draft[key].trim();
    if (!value) return setError('Enter a value before adding it.');
    const exists = config[key].some((item) => item.toLowerCase() === value.toLowerCase());
    if (exists) return setError(`${value} already exists.`);
    const next = { ...config, [key]: uniqueList([...config[key], value]) };
    setDraft({ ...draft, [key]: '' });
    await saveConfig(next);
  };

  const removeItem = async (key: keyof KbConfig, value: string) => {
    const next = { ...config, [key]: config[key].filter((item) => item !== value) };
    await saveConfig(next);
  };

  const groups: Array<{ key: keyof KbConfig; title: string; help: string }> = [
    { key: 'categories', title: 'Categories', help: 'Top-level Knowledge Base groupings.' },
    { key: 'subcategories', title: 'Subcategories', help: 'Secondary article groupings.' },
    { key: 'sections', title: 'Sections', help: 'Optional article sections.' },
    { key: 'tags', title: 'Tags', help: 'Reusable article labels.' },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-xl font-bold text-zinc-900"><FolderTree className="h-5 w-5 text-primary" /> Knowledge Base</h2>
        <p className="mt-1 text-sm text-zinc-500">Manage categories, subcategories, sections, and tags directly. These values are independent from field dropdowns and are used by article creation.</p>
        {message && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
        {error && <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {groups.map((group) => (
          <section key={group.key} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h3 className="font-bold text-zinc-900">{group.title}</h3>
            <p className="text-xs text-zinc-500">{group.help}</p>
            <div className="mt-4 flex gap-2">
              <input value={draft[group.key]} onChange={(e) => setDraft({ ...draft, [group.key]: e.target.value })} placeholder={`Add ${group.title.slice(0, -1).toLowerCase()}`} className="min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
              <button onClick={() => addItem(group.key)} className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-white"><Plus className="h-4 w-4" /> Add</button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {config[group.key].length === 0 && <p className="text-sm text-zinc-400">No values yet.</p>}
              {config[group.key].map((value) => (
                <span key={value} className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-semibold text-zinc-700">
                  {value}
                  <button onClick={() => removeItem(group.key, value)} className="text-zinc-400 hover:text-rose-600" aria-label={`Remove ${value}`}><Trash2 className="h-3 w-3" /></button>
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
  const [tab, setTab] = useState<'fields' | 'knowledge'>('fields');
  const tabs = [
    { id: 'fields', label: 'Fields', icon: FileText, description: 'Define field name, type, module, and dropdown options.' },
    { id: 'knowledge', label: 'Knowledge Base', icon: FolderTree, description: 'Manage article categories, sections, and tags.' },
  ] as const;

  return (
    <div className="space-y-6 pb-12">
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Admin Panel → Data Configuration</p>
        <h1 className="text-3xl font-bold text-zinc-900">Data Configuration</h1>
        <p className="mt-1 max-w-3xl text-sm text-zinc-500">A simplified configuration hub. Fields define the data model; Knowledge Base taxonomy is managed independently. Existing routes continue to open this page for compatibility.</p>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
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
      {tab === 'knowledge' && <KnowledgeBaseConfiguration />}
    </div>
  );
}
