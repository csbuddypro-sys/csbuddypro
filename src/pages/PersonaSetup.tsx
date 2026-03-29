import { useEffect, useState } from 'react';

export default function PersonaSetup() {
  const [personas, setPersonas] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const load = async () => {
    const res = await fetch('/api/contact-personas');
    const data = await res.json();
    if (Array.isArray(data)) setPersonas(data);
  };

  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!name.trim()) return;
    await fetch('/api/contact-personas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description }),
    });
    setName('');
    setDescription('');
    load();
  };

  return (
    <div className="space-y-6 pb-12">
      <h1 className="text-3xl font-bold text-zinc-900">Contact Persona Setup</h1>
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6 space-y-3 max-w-3xl">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Persona name" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Persona description" className="w-full px-4 py-2 border border-zinc-200 rounded-lg" />
        <button onClick={add} className="px-4 py-2 bg-primary text-white rounded-lg">Add Persona</button>
      </div>
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm">
        <div className="p-4 border-b border-zinc-100 font-bold">Configured Personas</div>
        <div className="divide-y divide-zinc-100">
          {personas.map((p) => (
            <div key={p.id} className="p-4">
              <p className="font-semibold text-zinc-900">{p.name}</p>
              <p className="text-sm text-zinc-600">{p.description || '—'}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
