import { useState, useEffect } from 'react';
import {
  Target, Users, User, Calendar, Plus,
  TrendingUp, Trash2, Pencil, X, CheckCircle2
} from 'lucide-react';
import { motion } from 'motion/react';
import { useAuth } from '../auth';
import { format } from 'date-fns';

interface Goal {
  id: string;
  title: string;
  description: string | null;
  targetValue: string;
  currentValue: string;
  unit: string;
  dueDate: string;
  isTeamGoal: boolean;
  ownerId: string | null;
  ownerName: string | null;
}

const UNITS = ['%', 'count', 'days', '$', 'score'];

const emptyForm = {
  title: '',
  description: '',
  targetValue: '',
  currentValue: '0',
  unit: '%',
  dueDate: '',
  isTeamGoal: true,
};

export default function Goals() {
  const { user } = useAuth();
  const [goals, setGoals]         = useState<Goal[]>([]);
  const [loading, setLoading]     = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editGoal, setEditGoal]   = useState<Goal | null>(null);
  const [saving, setSaving]       = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [form, setForm]           = useState(emptyForm);

  const fetchGoals = async () => {
    try {
      const res = await fetch('/api/goals');
      if (res.ok) setGoals(await res.json());
    } catch (err) {
      console.error('Failed to fetch goals', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchGoals(); }, []);

  const openAdd = () => {
    setEditGoal(null);
    setForm(emptyForm);
    setShowModal(true);
  };

  const openEdit = (goal: Goal) => {
    setEditGoal(goal);
    setForm({
      title:        goal.title,
      description:  goal.description || '',
      targetValue:  goal.targetValue,
      currentValue: goal.currentValue,
      unit:         goal.unit,
      dueDate:      goal.dueDate ? format(new Date(goal.dueDate), 'yyyy-MM-dd') : '',
      isTeamGoal:   goal.isTeamGoal,
    });
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.title || !form.targetValue || !form.dueDate) return;
    setSaving(true);
    try {
      const url    = editGoal ? `/api/goals/${editGoal.id}` : '/api/goals';
      const method = editGoal ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        setShowModal(false);
        fetchGoals();
      }
    } catch (err) {
      console.error('Failed to save goal', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this goal? This cannot be undone.')) return;
    try {
      const res = await fetch(`/api/goals/${id}`, { method: 'DELETE' });
      if (res.ok) fetchGoals();
    } catch (err) {
      console.error('Failed to delete goal', err);
    }
  };

  // Inline progress update
  const handleProgressUpdate = async (goal: Goal, newValue: string) => {
    setUpdatingId(goal.id);
    try {
      await fetch(`/api/goals/${goal.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...goal, currentValue: newValue, dueDate: format(new Date(goal.dueDate), 'yyyy-MM-dd') }),
      });
      fetchGoals();
    } catch (err) {
      console.error('Failed to update progress', err);
    } finally {
      setUpdatingId(null);
    }
  };

  const teamGoals       = goals.filter(g => g.isTeamGoal);
  const individualGoals = goals.filter(g => !g.isTeamGoal);

  const overallProgress = goals.length > 0
    ? Math.round(goals.reduce((sum, g) => {
        const pct = Math.min(100, (Number(g.currentValue) / Number(g.targetValue)) * 100);
        return sum + pct;
      }, 0) / goals.length)
    : 0;

  const GoalCard = ({ goal }: { goal: Goal }) => {
    const progress  = Math.min(100, (Number(goal.currentValue) / Number(goal.targetValue)) * 100);
    const isOnTrack = progress >= 70;
    const isBehind  = progress < 50;
    const [localVal, setLocalVal] = useState(goal.currentValue);

    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-2xl border border-zinc-200 p-5 hover:shadow-sm transition-shadow"
      >
        <div className="flex items-start justify-between mb-3">
          <div className="flex-1 min-w-0">
            <h3 className="font-bold text-zinc-900 text-sm">{goal.title}</h3>
            {goal.description && <p className="text-xs text-zinc-400 mt-0.5 line-clamp-1">{goal.description}</p>}
          </div>
          <div className="flex items-center gap-1 ml-2 shrink-0">
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
              isBehind  ? 'bg-rose-50 text-rose-600' :
              isOnTrack ? 'bg-green-50 text-green-700' :
                          'bg-amber-50 text-amber-700'
            }`}>
              {isBehind ? 'Behind' : isOnTrack ? 'On Track' : 'At Risk'}
            </span>
            {user?.role === 'admin' && (
              <>
                <button onClick={() => openEdit(goal)} className="p-1 text-zinc-300 hover:text-zinc-600 rounded transition-colors">
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button onClick={() => handleDelete(goal.id)} className="p-1 text-zinc-300 hover:text-red-500 rounded transition-colors">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mb-3">
          <div className="flex justify-between items-center mb-1">
            <span className="text-xs text-zinc-500">{Math.round(progress)}% complete</span>
            <span className="text-xs font-semibold text-zinc-700">
              {goal.currentValue} / {goal.targetValue} {goal.unit}
            </span>
          </div>
          <div className="w-full h-2 bg-zinc-100 rounded-full overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${progress}%` }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
              className={`h-full rounded-full ${
                isBehind  ? 'bg-rose-400' :
                isOnTrack ? 'bg-primary'  :
                            'bg-amber-400'
              }`}
            />
          </div>
        </div>

        {/* Inline progress update */}
        <div className="flex items-center gap-2">
          <input
            type="number"
            value={localVal}
            onChange={e => setLocalVal(e.target.value)}
            className="w-24 px-2.5 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:ring-1 focus:ring-primary outline-none"
            placeholder="Current"
          />
          <button
            onClick={() => handleProgressUpdate(goal, localVal)}
            disabled={updatingId === goal.id}
            className="px-3 py-1.5 bg-zinc-900 text-white text-xs font-bold rounded-lg hover:bg-zinc-700 transition-colors disabled:opacity-40"
          >
            {updatingId === goal.id ? '...' : 'Update'}
          </button>
          <div className="flex items-center gap-1 ml-auto text-zinc-400">
            <Calendar className="w-3 h-3" />
            <span className="text-[10px]">
              {goal.dueDate ? format(new Date(goal.dueDate), 'dd MMM yyyy') : '—'}
            </span>
          </div>
        </div>
      </motion.div>
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">Goals</h1>
          <p className="text-zinc-500 mt-1">Track strategic objectives and team performance.</p>
        </div>
        {user?.role === 'admin' && (
          <button
            onClick={openAdd}
            className="flex items-center gap-2 px-4 py-2 bg-zinc-900 text-white rounded-lg text-sm font-bold hover:bg-zinc-700 transition-colors"
          >
            <Plus className="w-4 h-4" /> Add Goal
          </button>
        )}
      </div>

      {/* ── Overall Progress Banner ── */}
      {goals.length > 0 && (
        <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/20 rounded-2xl p-6 flex items-center gap-6">
          <div className="w-16 h-16 rounded-2xl bg-primary/20 flex items-center justify-center shrink-0">
            <TrendingUp className="w-7 h-7 text-primary" />
          </div>
          <div className="flex-1">
            <p className="text-sm text-primary font-semibold mb-1">Overall Goal Progress</p>
            <div className="w-full h-3 bg-white/60 rounded-full overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${overallProgress}%` }}
                transition={{ duration: 0.8 }}
                className="h-full bg-primary rounded-full"
              />
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="text-3xl font-black text-primary">{overallProgress}%</p>
            <p className="text-xs text-zinc-500">across {goals.length} goals</p>
          </div>
        </div>
      )}

      {goals.length === 0 && (
        <div className="bg-white rounded-2xl border border-zinc-200 py-16 text-center">
          <Target className="w-10 h-10 mx-auto mb-3 text-zinc-300" />
          <p className="font-semibold text-zinc-500">No goals set yet</p>
          {user?.role === 'admin' && (
            <button onClick={openAdd} className="mt-3 text-sm text-primary underline">
              Create your first goal
            </button>
          )}
        </div>
      )}

      {/* ── Team Goals ── */}
      {teamGoals.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-4">
            <Users className="w-4 h-4 text-zinc-500" />
            <h2 className="text-base font-bold text-zinc-900">Team Goals</h2>
            <span className="text-xs text-zinc-400 bg-zinc-100 px-2 py-0.5 rounded-full">{teamGoals.length}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {teamGoals.map(goal => (
              <div key={goal.id}>
                <GoalCard goal={goal} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Individual Goals ── */}
      {individualGoals.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-4">
            <User className="w-4 h-4 text-zinc-500" />
            <h2 className="text-base font-bold text-zinc-900">Individual Goals</h2>
            <span className="text-xs text-zinc-400 bg-zinc-100 px-2 py-0.5 rounded-full">{individualGoals.length}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {individualGoals.map(goal => (
              <div key={goal.id}>
                <GoalCard goal={goal} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Add / Edit Modal ── */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden"
          >
            <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-zinc-900">{editGoal ? 'Edit Goal' : 'Add New Goal'}</h2>
              <button onClick={() => setShowModal(false)} className="p-2 hover:bg-zinc-100 rounded-full">
                <X className="w-5 h-5 text-zinc-400" />
              </button>
            </div>

            <div className="p-8 space-y-5">
              {/* Title */}
              <div>
                <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                  Goal Title <span className="text-red-500">*</span>
                </label>
                <input
                  autoFocus
                  type="text"
                  value={form.title}
                  onChange={e => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Reduce Churn to 4%"
                  className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                />
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">Description</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={e => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional context..."
                  className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                />
              </div>

              {/* Target / Current / Unit */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                    Target <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    value={form.targetValue}
                    onChange={e => setForm({ ...form, targetValue: e.target.value })}
                    placeholder="100"
                    className="w-full px-3 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">Current</label>
                  <input
                    type="number"
                    value={form.currentValue}
                    onChange={e => setForm({ ...form, currentValue: e.target.value })}
                    placeholder="0"
                    className="w-full px-3 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">Unit</label>
                  <select
                    value={form.unit}
                    onChange={e => setForm({ ...form, unit: e.target.value })}
                    className="w-full px-3 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                  >
                    {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
              </div>

              {/* Due Date */}
              <div>
                <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                  Due Date <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  value={form.dueDate}
                  onChange={e => setForm({ ...form, dueDate: e.target.value })}
                  className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                />
              </div>

              {/* Team vs Individual */}
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    checked={form.isTeamGoal}
                    onChange={() => setForm({ ...form, isTeamGoal: true })}
                    className="text-primary"
                  />
                  <span className="text-sm text-zinc-700 font-medium flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> Team Goal
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    checked={!form.isTeamGoal}
                    onChange={() => setForm({ ...form, isTeamGoal: false })}
                    className="text-primary"
                  />
                  <span className="text-sm text-zinc-700 font-medium flex items-center gap-1">
                    <User className="w-3.5 h-3.5" /> Individual Goal
                  </span>
                </label>
              </div>
            </div>

            <div className="px-8 py-5 border-t border-zinc-100 flex gap-3">
              <button
                onClick={() => setShowModal(false)}
                className="flex-1 py-2.5 bg-zinc-100 text-zinc-700 rounded-xl text-sm font-bold hover:bg-zinc-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving || !form.title || !form.targetValue || !form.dueDate}
                className="flex-1 py-2.5 bg-zinc-900 text-white rounded-xl text-sm font-bold hover:bg-zinc-700 transition-colors disabled:opacity-40"
              >
                {saving ? 'Saving...' : editGoal ? 'Save Changes' : 'Create Goal'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
