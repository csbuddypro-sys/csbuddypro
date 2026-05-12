import { useEffect, useState } from 'react';

export default function AdminAISettings() {
  const [form, setForm] = useState({ provider: 'openai', model: 'gpt-4o-mini', apiKey: '', isActive: false });
  const [saved, setSaved] = useState('');

  const load = async () => {
    const res = await fetch('/api/admin/ai-config');
    const data = await res.json();
    if (data) setForm({
      provider: data.provider || 'openai',
      model: data.model || 'gpt-4o-mini',
      apiKey: data.apiKey || '',
      isActive: Boolean(data.isActive),
    });
  };

  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    const res = await fetch('/api/admin/ai-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setSaved('Saved successfully');
      load();
    } else {
      setSaved('Failed to save');
    }
  };

  return (
    <div className="max-w-3xl space-y-6 pb-12">
      <div>
        <h1 className="text-3xl font-bold text-zinc-900">AI Integration Settings</h1>
        <p className="text-zinc-500 mt-1">Configure provider and API key. AI prioritization is enabled only when active + key are set.</p>
      </div>

      <div className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <select value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} className="px-4 py-2 border border-zinc-200 rounded-lg">
            <option value="openai">OpenAI</option>
            <option value="gemini">Gemini</option>
          </select>
          <input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="Model (e.g. gpt-4o-mini)" className="px-4 py-2 border border-zinc-200 rounded-lg" />
        </div>

        <input
          value={form.apiKey}
          onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
          placeholder="API Key"
          type="password"
          className="w-full px-4 py-2 border border-zinc-200 rounded-lg"
        />

        <label className="flex items-center gap-2 text-sm text-zinc-700">
          <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
          Activate AI prioritization
        </label>

        <button onClick={save} className="px-4 py-2 bg-primary text-white rounded-lg">Save AI Settings</button>
        {saved && <p className="text-sm text-zinc-600">{saved}</p>}
      </div>
    </div>
  );
}
