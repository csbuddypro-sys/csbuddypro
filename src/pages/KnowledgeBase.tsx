import { useEffect, useState } from 'react';

export default function KnowledgeBase() {
  const [rows, setRows] = useState<any[]>([]);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [showInPortalHelp, setShowInPortalHelp] = useState(true);

  const load = async () => {
    const res = await fetch('/api/knowledge-base');
    const data = await res.json();
    if (Array.isArray(data)) setRows(data);
  };
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!question.trim() || !answer.trim()) return;
    const res = await fetch('/api/knowledge-base', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, answer, showInPortalHelp }),
    });
    if (!res.ok) return alert('Failed to add FAQ');
    setQuestion(''); setAnswer(''); setShowInPortalHelp(true); load();
  };

  return <div className="space-y-6 pb-12">
    <h1 className="text-3xl font-bold">Knowledge Base</h1>
    <div className="bg-white border border-zinc-200 rounded-xl p-4 space-y-3 max-w-3xl">
      <input value={question} onChange={e => setQuestion(e.target.value)} placeholder="FAQ question" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
      <textarea value={answer} onChange={e => setAnswer(e.target.value)} placeholder="FAQ answer" className="w-full px-3 py-2 border border-zinc-200 rounded-lg" />
      <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={showInPortalHelp} onChange={e => setShowInPortalHelp(e.target.checked)} />Show in customer portal help section</label>
      <button onClick={add} className="px-4 py-2 bg-primary text-white rounded-lg">Add FAQ</button>
    </div>
    <div className="space-y-3">{rows.map((r) => <div key={r.id} className="bg-white border border-zinc-200 rounded-xl p-4"><p className="font-semibold">{r.question}</p><p className="text-zinc-600 mt-1">{r.answer}</p><p className="text-xs mt-2">Portal Help: {r.showInPortalHelp ? 'Yes' : 'No'}</p></div>)}</div>
  </div>;
}
