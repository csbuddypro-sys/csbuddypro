import { useEffect, useMemo, useState } from 'react';
import { Circle, Plus } from 'lucide-react';

export default function Tasks() {
  const [tasks, setTasks] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [accountId, setAccountId] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('');

  const loadTasks = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (priorityFilter) params.set('priority', priorityFilter);
      if (accountFilter) params.set('accountId', accountFilter);
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(`/api/tasks${query}`);
      const data = await res.json();
      if (Array.isArray(data)) setTasks(data);
    } finally {
      setLoading(false);
    }
  };

  const loadAccounts = async () => {
    const res = await fetch('/api/accounts');
    const data = await res.json();
    if (Array.isArray(data)) setAccounts(data);
  };

  useEffect(() => {
    loadTasks();
    loadAccounts();
  }, [priorityFilter, accountFilter]);

  const openTasks = useMemo(() => tasks.filter(t => t.status !== 'Completed' && t.status !== 'Archived'), [tasks]);
  const doneTasks = useMemo(() => tasks.filter(t => t.status === 'Completed'), [tasks]);
  const archivedTasks = useMemo(() => tasks.filter(t => t.status === 'Archived'), [tasks]);

  const createTask = async () => {
    if (!title.trim()) return;
    await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        dueDate: dueDate || null,
        priority,
        accountId: accountId || null,
      }),
    });
    setTitle('');
    setDueDate('');
    setPriority('Medium');
    setAccountId('');
    loadTasks();
  };

  const markDone = async (id: string) => {
    await fetch(`/api/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Completed' }),
    });
    loadTasks();
  };

  const archiveTask = async (id: string) => {
    await fetch(`/api/tasks/${id}/archive`, { method: 'POST' });
    loadTasks();
  };

  return (
    <div className="space-y-8 pb-12">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Task Manager</h1>
          <p className="text-zinc-500 mt-1">Manual + automated action items with due dates and completion tracking.</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-6">
        <h2 className="font-bold text-zinc-900 mb-4">Create Task</h2>
        <div className="flex flex-col md:flex-row gap-3 flex-wrap">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Task title"
            className="flex-1 px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm"
          />
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm"
          >
            <option value="">General</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>{acc.name}</option>
            ))}
          </select>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm"
          >
            <option value="Low">Low</option>
            <option value="Medium">Medium</option>
            <option value="High">High</option>
          </select>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm"
          />
          <button onClick={createTask} className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium flex items-center gap-2">
            <Plus className="w-4 h-4" />
            Add Task
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-4">
        <div className="flex flex-col md:flex-row gap-3">
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm"
          >
            <option value="">All Priorities</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm"
          >
            <option value="">All Customers</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>{acc.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm">
          <div className="p-5 border-b border-zinc-100 font-bold">Open Tasks ({openTasks.length})</div>
          <div className="divide-y divide-zinc-100">
            {loading && <div className="p-5 text-sm text-zinc-500">Loading...</div>}
            {!loading && openTasks.length === 0 && <div className="p-5 text-sm text-zinc-500">No open tasks.</div>}
            {openTasks.map(task => (
              <div key={task.id} className="p-5 flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-zinc-900">{task.title}</p>
                  <p className="text-xs text-zinc-600 mt-1">{task.accountName || 'General'} • {task.priority}</p>
                  {task.dueDate && <p className="text-xs text-zinc-500 mt-1">Due {new Date(task.dueDate).toLocaleDateString()}</p>}
                </div>
                <button onClick={() => markDone(task.id)} className="text-emerald-600 hover:text-emerald-700">
                  <Circle className="w-5 h-5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm">
          <div className="p-5 border-b border-zinc-100 font-bold">Completed ({doneTasks.length})</div>
          <div className="divide-y divide-zinc-100">
            {doneTasks.length === 0 && <div className="p-5 text-sm text-zinc-500">No completed tasks yet.</div>}
            {doneTasks.map(task => (
              <div key={task.id} className="p-5 flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-zinc-500 line-through">{task.title}</p>
                  <p className="text-xs text-zinc-500 mt-1">{task.accountName || 'General'}</p>
                </div>
                <button onClick={() => archiveTask(task.id)} className="text-zinc-500 hover:text-zinc-700 text-xs">
                  Archive
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm">
        <div className="p-5 border-b border-zinc-100 font-bold">Archived ({archivedTasks.length})</div>
        <div className="divide-y divide-zinc-100">
          {archivedTasks.length === 0 && <div className="p-5 text-sm text-zinc-500">No archived tasks yet.</div>}
          {archivedTasks.map(task => (
            <div key={task.id} className="p-5">
              <p className="font-semibold text-zinc-500">{task.title}</p>
              <p className="text-xs text-zinc-500 mt-1">{task.accountName || 'General'} • {task.priority}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
