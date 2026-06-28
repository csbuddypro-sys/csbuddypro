import { useState, useEffect } from 'react';
import {
  Phone, Mail, Users, FileText, Plus, Trash2,
  X, Calendar, ChevronRight, Clock
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../auth';
import { format, formatDistanceToNow } from 'date-fns';

const formatAssignmentRole = (role: string) => {
  const value = String(role || '').toLowerCase();
  if (value === 'secondary2') return 'Secondary CSA 2';
  return value ? value.replace(/\b\w/g, (c) => c.toUpperCase()) : 'CSA';
};

interface Interaction {
  id: string;
  userId: string;
  userName: string;
  type: string;
  date: string;
  summary: string;
  nextAction: string | null;
  nextActionDate: string | null;
  createdAt: string;
}

const INTERACTION_TYPES = [
  { id: 'Call',    icon: Phone,    color: 'bg-green-100 text-green-700',   dot: 'bg-green-500'  },
  { id: 'Email',   icon: Mail,     color: 'bg-blue-100 text-blue-700',     dot: 'bg-blue-500'   },
  { id: 'Meeting', icon: Users,    color: 'bg-purple-100 text-purple-700', dot: 'bg-purple-500' },
  { id: 'Note',    icon: FileText, color: 'bg-amber-100 text-amber-700',   dot: 'bg-amber-500'  },
];

const getTypeStyle = (type: string) =>
  INTERACTION_TYPES.find(t => t.id === type) || INTERACTION_TYPES[3];

interface Props {
  accountId: string;
  canLog?: boolean;
}

export default function InteractionLog({ accountId, canLog = true }: Props) {
  const { user }                  = useAuth();
  const [items, setItems]         = useState<Interaction[]>([]);
  const [assignees, setAssignees] = useState<Array<{ csmId: string; csmName: string; roleType: string }>>([]);
  const [loading, setLoading]     = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving]       = useState(false);
  const [form, setForm]           = useState({
    type:           'Call',
    date:           format(new Date(), "yyyy-MM-dd'T'HH:mm"),
    summary:        '',
    nextAction:     '',
    nextActionDate: '',
    createTask:     false,
    taskAssignedTo: '',
  });

  const fetchItems = async () => {
    try {
      const res = await fetch(`/api/accounts/${accountId}/interactions`);
      if (res.ok) setItems(await res.json());
    } catch (err) {
      console.error('Failed to fetch interactions', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchItems(); }, [accountId]);
  useEffect(() => {
    fetch(`/api/accounts/${accountId}/assignments`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setAssignees(data);
      })
      .catch((err) => console.error('Failed to fetch assignees', err));
  }, [accountId]);

  const resetForm = () => setForm({
    type:           'Call',
    date:           format(new Date(), "yyyy-MM-dd'T'HH:mm"),
    summary:        '',
    nextAction:     '',
    nextActionDate: '',
    createTask:     false,
    taskAssignedTo: '',
  });

  const handleAdd = async () => {
    if (!form.summary.trim()) return;
    setSaving(true);
    try {
      const payload: any = { ...form };
      if (!form.nextAction.trim()) {
        payload.createTask = false;
        payload.taskAssignedTo = '';
      }

      const res = await fetch(`/api/accounts/${accountId}/interactions`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(payload),
      });
      if (res.ok) {
        setShowModal(false);
        resetForm();
        fetchItems();
      }
    } catch (err) {
      console.error('Failed to log interaction', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this interaction log?')) return;
    try {
      const res = await fetch(`/api/accounts/${accountId}/interactions/${id}`, {
        method: 'DELETE',
      });
      if (res.ok) fetchItems();
    } catch (err) {
      console.error('Failed to delete interaction', err);
    }
  };

  return (
    <div>
      {/* ── Header ── */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-lg font-bold text-zinc-900">Interaction Log</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {items.length} interaction{items.length !== 1 ? 's' : ''} logged
          </p>
        </div>
        {canLog && (
          <button
            onClick={() => { resetForm(); setShowModal(true); }}
            className="flex items-center gap-2 px-4 py-2 bg-zinc-900 text-white rounded-xl text-sm font-bold hover:bg-zinc-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Log Interaction
          </button>
        )}
      </div>

      {/* ── Timeline ── */}
      {loading ? (
        <div className="py-10 flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </div>
      ) : items.length === 0 ? (
        <div className="py-12 text-center bg-zinc-50 rounded-2xl border border-dashed border-zinc-200">
          <FileText className="w-8 h-8 mx-auto mb-2 text-zinc-300" />
          <p className="text-sm font-medium text-zinc-500">No interactions logged yet</p>
          <button
            onClick={() => { resetForm(); setShowModal(true); }}
            className="mt-2 text-xs text-primary underline"
          >
            Log your first interaction
          </button>
        </div>
      ) : (
        <div className="relative">
          {/* Vertical timeline line */}
          <div className="absolute left-[18px] top-2 bottom-2 w-px bg-zinc-100" />

          <div className="space-y-4">
            <AnimatePresence>
              {items.map(item => {
                const style     = getTypeStyle(item.type);
                const Icon      = style.icon;
                const canDelete = user?.id === item.userId || user?.role === 'admin';

                return (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="flex gap-4 relative"
                  >
                    {/* Type icon */}
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 z-10 ${style.color}`}>
                      <Icon className="w-4 h-4" />
                    </div>

                    {/* Card */}
                    <div className="flex-1 bg-white border border-zinc-100 rounded-2xl p-4 shadow-sm hover:shadow-md transition-shadow">
                      {/* Card header */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${style.color}`}>
                            {item.type}
                          </span>
                          <span className="text-xs text-zinc-400 flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {format(new Date(item.date), 'dd MMM yyyy, h:mm a')}
                          </span>
                          <span className="text-xs text-zinc-300">·</span>
                          <span className="text-xs text-zinc-400">{item.userName}</span>
                        </div>
                        {canDelete && (
                          <button
                            onClick={() => handleDelete(item.id)}
                            className="p-1 text-zinc-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                            title="Delete interaction"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Summary */}
                      <p className="text-sm text-zinc-700 mt-2 leading-relaxed">
                        {item.summary}
                      </p>

                      {/* Next Action */}
                      {item.nextAction && (
                        <div className="mt-3 flex items-start gap-2 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                          <ChevronRight className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-xs font-bold text-amber-700 uppercase tracking-wide mb-0.5">
                              Next Action
                            </p>
                            <p className="text-xs text-amber-800">{item.nextAction}</p>
                            {item.nextActionDate && (
                              <p className="text-[10px] text-amber-500 mt-0.5 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                Due {format(new Date(item.nextActionDate), 'dd MMM yyyy')}
                                {' · '}
                                {formatDistanceToNow(new Date(item.nextActionDate), { addSuffix: true })}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Logged time */}
                      <p className="text-[10px] text-zinc-300 mt-2">
                        logged {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* ── Log Interaction Modal ── */}
      <AnimatePresence>
        {showModal && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
                <h2 className="text-xl font-bold text-zinc-900">Log Interaction</h2>
                <button
                  onClick={() => setShowModal(false)}
                  className="p-2 hover:bg-zinc-100 rounded-full transition-colors"
                >
                  <X className="w-5 h-5 text-zinc-400" />
                </button>
              </div>

              <div className="p-8 space-y-5">
                {/* Type selector */}
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-2">
                    Type
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {INTERACTION_TYPES.map(t => {
                      const Icon = t.icon;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setForm({ ...form, type: t.id })}
                          className={`p-3 rounded-xl border flex flex-col items-center gap-1.5 text-xs font-semibold transition-all ${
                            form.type === t.id
                              ? `${t.color} border-current`
                              : 'bg-white border-zinc-200 text-zinc-500 hover:border-zinc-300'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          {t.id}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Date & Time */}
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                    Date & Time <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={form.date}
                    onChange={e => setForm({ ...form, date: e.target.value })}
                    className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                  />
                </div>

                {/* Summary */}
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                    Summary <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    autoFocus
                    rows={3}
                    placeholder="What was discussed? Key outcomes, decisions made..."
                    value={form.summary}
                    onChange={e => setForm({ ...form, summary: e.target.value })}
                    className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none resize-none"
                  />
                </div>

                {/* Next Action */}
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                    Next Action
                    <span className="text-zinc-300 font-normal normal-case ml-1">(optional)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Send renewal proposal"
                    value={form.nextAction}
                    onChange={e => setForm({ ...form, nextAction: e.target.value })}
                    className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                  />
                </div>

                {/* Next Action Due Date — only shows when nextAction is filled */}
                {form.nextAction.trim() && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                  >
                    <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                      Due Date
                    </label>
                    <input
                      type="date"
                      value={form.nextActionDate}
                      onChange={e => setForm({ ...form, nextActionDate: e.target.value })}
                      className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                    />

                    <label className="mt-3 flex items-center gap-2 text-xs text-zinc-600">
                      <input
                        type="checkbox"
                        checked={form.createTask}
                        onChange={e => setForm({ ...form, createTask: e.target.checked })}
                        className="w-4 h-4 rounded border-zinc-300"
                      />
                      Create a follow-up task from this next action
                    </label>

                    {form.createTask && (
                      <div className="mt-2">
                        <label className="block text-xs font-bold text-zinc-500 uppercase tracking-wide mb-1.5">
                          Assign Task To
                        </label>
                        <select
                          value={form.taskAssignedTo}
                          onChange={(e) => setForm({ ...form, taskAssignedTo: e.target.value })}
                          className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none"
                        >
                          <option value="">Myself (default)</option>
                          {assignees.map((a) => (
                            <option key={a.csmId} value={a.csmId}>{a.csmName} ({formatAssignmentRole(a.roleType)})</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </motion.div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-8 py-5 border-t border-zinc-100 flex gap-3">
                <button
                  onClick={() => setShowModal(false)}
                  className="flex-1 py-2.5 bg-zinc-100 text-zinc-700 rounded-xl text-sm font-bold hover:bg-zinc-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAdd}
                  disabled={saving || !form.summary.trim()}
                  className="flex-1 py-2.5 bg-zinc-900 text-white rounded-xl text-sm font-bold hover:bg-zinc-700 transition-colors disabled:opacity-40"
                >
                  {saving ? 'Saving...' : 'Log Interaction'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
