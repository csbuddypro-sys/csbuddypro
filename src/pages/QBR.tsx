import { useState, useEffect, useMemo, type FormEvent } from "react";
import {
  Plus,
  Search,
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  Download,
  ArrowRight,
  X,
  RefreshCw,
} from "lucide-react";
import { exportToCSV } from "../lib/csv";
import { useAuth } from "../auth";

interface QBRRecord {
  id: string;
  accountId: string;
  accountName: string;
  csmId: string;
  csmName: string;
  scheduledDate: string;
  completedDate?: string | null;
  status: "Scheduled" | "Completed" | "Missed";
  outcome?: string | null;
  risks?: string | null;
  nextSteps?: string | null;
  healthBefore?: number | null;
  healthAfter?: number | null;
}

interface Account {
  id: string;
  name: string;
}

const STATUS_OPTIONS = ["Scheduled", "Completed", "Missed"] as const;
const OUTCOME_OPTIONS = ["Positive", "Neutral", "Negative", "Rescheduling"];

export default function QBR() {
  const user = useAuth();
  const [qbrs, setQbrs] = useState<QBRRecord[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editingQbr, setEditingQbr] = useState<QBRRecord | null>(null);

  const emptyForm = {
    accountId: "",
    scheduledDate: new Date().toISOString().split("T")[0],
    completedDate: "",
    status: "Scheduled" as const,
    outcome: "",
    risks: "",
    nextSteps: "",
    healthBefore: "" as number | "",
    healthAfter: "" as number | "",
  };

  const [form, setForm] = useState(emptyForm);

  const fetchQbrs = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/qbr");
      const data = await res.json();
      if (Array.isArray(data)) setQbrs(data);
    } catch (err) {
      console.error("Error fetching QBRs", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchAccounts = async () => {
    try {
      const res = await fetch("/api/accounts");
      const data = await res.json();
      if (Array.isArray(data)) setAccounts(data);
    } catch (err) {
      console.error("Error fetching accounts", err);
    }
  };

  useEffect(() => {
    fetchQbrs();
    fetchAccounts();
  }, []);

  const openCreate = () => {
    setEditingQbr(null);
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEdit = (qbr: QBRRecord) => {
    setEditingQbr(qbr);
    setForm({
      accountId: qbr.accountId,
      scheduledDate: qbr.scheduledDate?.split("T")[0] ?? "",
      completedDate: qbr.completedDate?.split("T")[0] ?? "",
      status: qbr.status,
      outcome: qbr.outcome ?? "",
      risks: qbr.risks ?? "",
      nextSteps: qbr.nextSteps ?? "",
      healthBefore: qbr.healthBefore ?? "",
      healthAfter: qbr.healthAfter ?? "",
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);

    const payload = {
      ...form,
      healthBefore: form.healthBefore !== "" ? Number(form.healthBefore) : null,
      healthAfter: form.healthAfter !== "" ? Number(form.healthAfter) : null,
      completedDate: form.completedDate || null,
    };

    try {
      const url = editingQbr ? `/api/qbr/${editingQbr.id}` : "/api/qbr";
      const method = editingQbr ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setShowForm(false);
        setEditingQbr(null);
        fetchQbrs();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Failed to save QBR");
      }
    } catch (err) {
      console.error("Error saving QBR", err);
      alert("An error occurred");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this QBR record?")) return;
    try {
      await fetch(`/api/qbr/${id}`, { method: "DELETE" });
      fetchQbrs();
    } catch (err) {
      console.error("Error deleting QBR", err);
    }
  };

  const handleExport = () => {
    const visible =
      user?.role === "admin"
        ? qbrs
        : qbrs.filter((q) => q.csmName === user?.name);

    exportToCSV(
      visible.map((q) => ({
        Account: q.accountName,
        CSM: q.csmName,
        "Scheduled Date": q.scheduledDate?.split("T")[0],
        "Completed Date": q.completedDate?.split("T")[0] ?? "N/A",
        Status: q.status,
        Outcome: q.outcome ?? "N/A",
        Risks: q.risks ?? "N/A",
        "Next Steps": q.nextSteps ?? "N/A",
        "Health Before": q.healthBefore ?? "N/A",
        "Health After": q.healthAfter ?? "N/A",
      })),
      "qbr-log"
    );
  };

  // Stats
  const stats = useMemo(() => {
    const mine =
      user?.role === "admin"
        ? qbrs
        : qbrs.filter((q) => q.csmName === user?.name);
    return {
      completed: mine.filter((q) => q.status === "Completed").length,
      scheduled: mine.filter((q) => q.status === "Scheduled").length,
      missed: mine.filter((q) => q.status === "Missed").length,
    };
  }, [qbrs, user]);

  // Filtered list
  const filtered = useMemo(() => {
    return qbrs.filter((q) => {
      const matchSearch =
        !search ||
        q.accountName?.toLowerCase().includes(search.toLowerCase()) ||
        q.csmName?.toLowerCase().includes(search.toLowerCase()) ||
        q.status?.toLowerCase().includes(search.toLowerCase());

      const matchStatus = statusFilter === "All" || q.status === statusFilter;

      const matchRole =
        user?.role === "admin" || q.csmName === user?.name;

      return matchSearch && matchStatus && matchRole;
    });
  }, [qbrs, search, statusFilter, user]);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "Completed":
        return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
      case "Scheduled":
        return <Clock className="w-4 h-4 text-blue-500" />;
      case "Missed":
        return <AlertCircle className="w-4 h-4 text-rose-500" />;
      default:
        return <Calendar className="w-4 h-4 text-zinc-400" />;
    }
  };

  const getStatusBadge = (status: string) => {
    const base = "px-2 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider";
    switch (status) {
      case "Completed":
        return `${base} bg-emerald-100 text-emerald-700`;
      case "Scheduled":
        return `${base} bg-blue-100 text-blue-700`;
      case "Missed":
        return `${base} bg-rose-100 text-rose-700`;
      default:
        return `${base} bg-zinc-100 text-zinc-600`;
    }
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900">QBR Tracker</h1>
          <p className="text-zinc-500 mt-1">
            Schedule and log Quarterly Business Reviews
          </p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 rounded-lg text-sm font-medium hover:bg-zinc-50 transition-colors"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            onClick={openCreate}
            className="flex items-center gap-2 px-4 py-2 bg-zinc-900 text-white rounded-lg text-sm font-medium hover:bg-zinc-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Log QBR
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Main table */}
        <div className="lg:col-span-3 space-y-6">
          <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
            {/* Search + filter */}
            <div className="p-6 border-b border-zinc-100 flex flex-wrap items-center gap-4">
              <div className="relative flex-1 min-w-[200px] max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by account, CSM, status…"
                  className="w-full pl-10 pr-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                />
              </div>
              <div className="flex gap-2">
                {["All", ...STATUS_OPTIONS].map((s) => (
                  <button
                    key={s}
                    onClick={() => setStatusFilter(s)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      statusFilter === s
                        ? "bg-zinc-900 text-white"
                        : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <button
                onClick={fetchQbrs}
                className="p-2 hover:bg-zinc-100 rounded-lg text-zinc-400 hover:text-zinc-700 transition-colors"
                title="Refresh"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            {/* Table */}
            {loading ? (
              <div className="p-8 space-y-4 animate-pulse">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-14 bg-zinc-100 rounded-xl" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-12 text-center text-zinc-400">
                <Calendar className="w-10 h-10 mx-auto mb-3 opacity-40" />
                <p className="font-medium">No QBRs found</p>
                <p className="text-sm mt-1">
                  {search || statusFilter !== "All"
                    ? "Try adjusting your filters"
                    : 'Click "Log QBR" to add the first one'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-zinc-50 text-zinc-500 text-xs uppercase tracking-wider">
                      <th className="px-6 py-4 font-semibold">Account</th>
                      <th className="px-6 py-4 font-semibold">Date</th>
                      <th className="px-6 py-4 font-semibold">Status</th>
                      <th className="px-6 py-4 font-semibold">Health Impact</th>
                      <th className="px-6 py-4 font-semibold">Outcome</th>
                      <th className="px-6 py-4 font-semibold">Next Steps</th>
                      <th className="px-6 py-4 font-semibold" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filtered.map((qbr) => (
                      <tr
                        key={qbr.id}
                        className="hover:bg-zinc-50 transition-colors group cursor-pointer"
                        onClick={() => openEdit(qbr)}
                      >
                        <td className="px-6 py-4">
                          <div className="flex flex-col">
                            <span className="font-semibold text-zinc-900">
                              {qbr.accountName}
                            </span>
                            <span className="text-xs text-zinc-500">
                              {qbr.csmName}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-sm text-zinc-600">
                          {qbr.scheduledDate?.split("T")[0]}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            {getStatusIcon(qbr.status)}
                            <span className={getStatusBadge(qbr.status)}>
                              {qbr.status}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          {qbr.healthAfter != null ? (
                            <div className="flex items-center gap-2 text-sm">
                              <span className="text-zinc-400">
                                {qbr.healthBefore}
                              </span>
                              <ArrowRight className="w-3 h-3 text-zinc-300" />
                              <span
                                className={`font-bold ${
                                  (qbr.healthAfter ?? 0) >
                                  (qbr.healthBefore ?? 0)
                                    ? "text-emerald-600"
                                    : "text-rose-500"
                                }`}
                              >
                                {qbr.healthAfter}
                              </span>
                            </div>
                          ) : (
                            <span className="text-sm text-zinc-400">–</span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          {qbr.outcome ? (
                            <span
                              className={`px-2 py-1 rounded text-xs font-medium ${
                                qbr.outcome === "Positive"
                                  ? "bg-emerald-100 text-emerald-700"
                                  : qbr.outcome === "Negative"
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-zinc-100 text-zinc-600"
                              }`}
                            >
                              {qbr.outcome}
                            </span>
                          ) : (
                            <span className="text-sm text-zinc-400">–</span>
                          )}
                        </td>
                        <td className="px-6 py-4 max-w-[180px]">
                          <p className="text-xs text-zinc-500 truncate">
                            {qbr.nextSteps ?? "–"}
                          </p>
                        </td>
                        <td
                          className="px-6 py-4 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() => handleDelete(qbr.id)}
                            className="p-2 hover:bg-rose-50 rounded-lg text-zinc-300 hover:text-rose-500 transition-colors opacity-0 group-hover:opacity-100"
                            title="Delete"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Sidebar stats */}
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
            <h2 className="text-lg font-bold text-zinc-900 mb-4">QBR Stats</h2>
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 bg-emerald-50 rounded-xl">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <span className="text-sm font-medium text-emerald-900">
                    Completed
                  </span>
                </div>
                <span className="text-lg font-bold text-emerald-600">
                  {stats.completed}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 bg-blue-50 rounded-xl">
                <div className="flex items-center gap-3">
                  <Clock className="w-5 h-5 text-blue-600" />
                  <span className="text-sm font-medium text-blue-900">
                    Scheduled
                  </span>
                </div>
                <span className="text-lg font-bold text-blue-600">
                  {stats.scheduled}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 bg-rose-50 rounded-xl">
                <div className="flex items-center gap-3">
                  <AlertCircle className="w-5 h-5 text-rose-600" />
                  <span className="text-sm font-medium text-rose-900">
                    Missed
                  </span>
                </div>
                <span className="text-lg font-bold text-rose-600">
                  {stats.missed}
                </span>
              </div>
            </div>
          </div>

          <div className="bg-zinc-900 p-6 rounded-2xl text-white">
            <h3 className="font-bold mb-2">QBR Points</h3>
            <p className="text-zinc-400 text-sm mb-4">
              Earn points for every QBR completed on time.
            </p>
            <div className="flex items-center gap-2 text-2xl font-bold text-accent">
              <Plus className="w-5 h-5" />
              10 pts
            </div>
          </div>
        </div>
      </div>

      {/* Log / Edit QBR Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            {/* Modal header */}
            <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <h2 className="text-xl font-bold text-zinc-900">
                {editingQbr ? "Edit QBR" : "Log QBR"}
              </h2>
              <button
                onClick={() => {
                  setShowForm(false);
                  setEditingQbr(null);
                }}
                className="p-2 hover:bg-zinc-100 rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-zinc-400" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-8 grid grid-cols-2 gap-6">
              {/* Account */}
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Account *
                </label>
                <select
                  required
                  value={form.accountId}
                  onChange={(e) =>
                    setForm({ ...form, accountId: e.target.value })
                  }
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                >
                  <option value="">Select account…</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Scheduled Date */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Scheduled Date *
                </label>
                <input
                  required
                  type="date"
                  value={form.scheduledDate}
                  onChange={(e) =>
                    setForm({ ...form, scheduledDate: e.target.value })
                  }
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                />
              </div>

              {/* Completed Date */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Completed Date
                </label>
                <input
                  type="date"
                  value={form.completedDate}
                  onChange={(e) =>
                    setForm({ ...form, completedDate: e.target.value })
                  }
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                />
              </div>

              {/* Status */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Status *
                </label>
                <select
                  required
                  value={form.status}
                  onChange={(e) =>
                    setForm({ ...form, status: e.target.value as any })
                  }
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              {/* Outcome */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Outcome
                </label>
                <select
                  value={form.outcome}
                  onChange={(e) =>
                    setForm({ ...form, outcome: e.target.value })
                  }
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                >
                  <option value="">Select…</option>
                  {OUTCOME_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>

              {/* Health Before */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Health Score Before (0–100)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.healthBefore}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      healthBefore:
                        e.target.value === "" ? "" : Number(e.target.value),
                    })
                  }
                  placeholder="e.g. 65"
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                />
              </div>

              {/* Health After */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Health Score After (0–100)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.healthAfter}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      healthAfter:
                        e.target.value === "" ? "" : Number(e.target.value),
                    })
                  }
                  placeholder="e.g. 78"
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all"
                />
              </div>

              {/* Risks */}
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Risks / Blockers
                </label>
                <textarea
                  rows={2}
                  value={form.risks}
                  onChange={(e) => setForm({ ...form, risks: e.target.value })}
                  placeholder="Champion left, budget freeze, low adoption…"
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all resize-none"
                />
              </div>

              {/* Next Steps */}
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Next Steps
                </label>
                <textarea
                  rows={2}
                  value={form.nextSteps}
                  onChange={(e) =>
                    setForm({ ...form, nextSteps: e.target.value })
                  }
                  placeholder="Schedule follow-up, share roadmap, involve support…"
                  className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all resize-none"
                />
              </div>

              {/* Action buttons */}
              <div className="col-span-2 flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingQbr(null);
                  }}
                  className="flex-1 px-4 py-3 bg-zinc-100 text-zinc-900 rounded-xl text-sm font-bold hover:bg-zinc-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 px-4 py-3 bg-zinc-900 text-white rounded-xl text-sm font-bold hover:bg-zinc-800 transition-colors disabled:opacity-50"
                >
                  {submitting
                    ? "Saving…"
                    : editingQbr
                    ? "Save Changes"
                    : "Log QBR"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
