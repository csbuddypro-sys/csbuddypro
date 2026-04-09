import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Eye, EyeOff, X, Plus, Edit2, Trash2 } from "lucide-react";

type UserWithStats = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "csm";
  accountCount: number;
  totalArr: string;
  avgHealth: number;
};

type Mode = "create" | "edit";

const emptyForm = {
  name: "",
  email: "",
  password: "",
  role: "csm" as "admin" | "csm",
};

export default function AdminUsers() {
  const [users, setUsers] = useState<UserWithStats[]>([]);
  const [loading, setLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [mode, setMode] = useState<Mode>("create");
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalError, setModalError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showPasswordField, setShowPasswordField] = useState(false);

  // Reset‑password modal state
  const [resetModal, setResetModal] = useState<{
    open: boolean;
    userId: string;
    userName: string;
  }>({ open: false, userId: "", userName: "" });
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetSuccess, setResetSuccess] = useState("");

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/admin/users", {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
      });
      const data = await res.json();
      setUsers(data);
    } catch (err) {
      console.error("Failed to fetch users", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const openCreate = () => {
    setMode("create");
    setForm(emptyForm);
    setEditingId(null);
    setShowPasswordField(true);
    setModalError("");
    setShowModal(true);
  };

  const openEdit = (user: UserWithStats) => {
    setMode("edit");
    setForm({
      name: user.name,
      email: user.email,
      password: "",
      role: user.role,
    });
    setEditingId(user.id);
    setShowPasswordField(false); // Only show password field if admin explicitly wants to change it
    setModalError("");
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setForm(emptyForm);
    setEditingId(null);
    setModalError("");
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setModalError("");

    if (!form.name || !form.email) {
      setModalError("Name and Email are required");
      return;
    }

    if (mode === "create" && !form.password) {
      setModalError("Password is required for new users");
      return;
    }

    if (form.password && form.password.length < 6) {
      setModalError("Password must be at least 6 characters");
      return;
    }

    setSaving(true);
    try {
      if (mode === "create") {
        const res = await fetch("/api/admin/users", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("token")}`,
          },
          body: JSON.stringify(form),
        });
        const data = await res.json();
        if (!res.ok) {
          setModalError(data.error || "Failed to create user");
        } else {
          closeModal();
          fetchUsers();
        }
      } else if (editingId) {
        // Update user (name, email, role, optional password)
        const payload: any = {
          name: form.name,
          email: form.email,
          role: form.role,
        };
        if (form.password) payload.password = form.password;

        const res = await fetch(`/api/admin/users/${editingId}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("token")}`,
          },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          setModalError(data.error || "Failed to update user");
        } else {
          closeModal();
          fetchUsers();
        }
      }
    } catch (err) {
      console.error("Error saving user", err);
      setModalError("Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this user?")) return;
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
      });
      if (!res.ok) {
        const data = await res.json();
        alert(data.error || "Failed to delete user");
        return;
      }
      fetchUsers();
    } catch (err) {
      console.error("Error deleting user", err);
      alert("Something went wrong. Please try again.");
    }
  };

  // Admin reset‑password handler
  const handleResetPassword = async () => {
    setResetError("");
    setResetSuccess("");

    if (newPassword.length < 6) {
      setResetError("Password must be at least 6 characters");
      return;
    }

    setResetLoading(true);
    try {
      const res = await fetch(
        `/api/admin/users/${resetModal.userId}/reset-password`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("token")}`,
          },
          body: JSON.stringify({ newPassword }),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        setResetError(data.error || "Failed to reset password");
        return;
      }

      setResetSuccess(
        `Password for ${resetModal.userName} updated successfully!`
      );
      setNewPassword("");
      setTimeout(() => {
        setResetModal({ open: false, userId: "", userName: "" });
        setResetSuccess("");
      }, 2000);
    } catch (err) {
      console.error("Error resetting password", err);
      setResetError("Something went wrong. Please try again.");
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50">
      <div className="max-w-6xl mx-auto px-6 py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-zinc-900">
              Team & Permissions
            </h1>
            <p className="text-sm text-zinc-500">
              Create and manage CSM team members and access.
            </p>
          </div>
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 text-white text-sm font-semibold hover:bg-zinc-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add User
          </button>
        </div>

        {/* Users Table */}
        <div className="bg-white rounded-2xl shadow-sm border border-zinc-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-zinc-100 flex justify-between items-center">
            <h2 className="text-sm font-semibold text-zinc-900">
              Team Members
            </h2>
            <span className="text-xs text-zinc-500">
              {users.length} users
            </span>
          </div>

          {loading ? (
            <div className="p-6 text-sm text-zinc-500">Loading users...</div>
          ) : users.length === 0 ? (
            <div className="p-6 text-sm text-zinc-500">
              No users found. Click &quot;Add User&quot; to create one.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-zinc-50 text-xs uppercase text-zinc-500">
                  <tr>
                    <th className="px-5 py-3 text-left">User</th>
                    <th className="px-5 py-3 text-left">Role</th>
                    <th className="px-5 py-3 text-left">Accounts</th>
                    <th className="px-5 py-3 text-left">Total ARR</th>
                    <th className="px-5 py-3 text-left">Avg Health</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {users.map((user) => (
                    <tr key={user.id} className="hover:bg-zinc-50">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-zinc-900 text-white flex items-center justify-center text-xs font-semibold">
                            {user.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-medium text-zinc-900">
                              {user.name}
                            </div>
                            <div className="text-xs text-zinc-500">
                              {user.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${
                            user.role === "admin"
                              ? "bg-amber-50 text-amber-700 border border-amber-100"
                              : "bg-blue-50 text-blue-700 border border-blue-100"
                          }`}
                        >
                          {user.role === "admin" ? "Admin" : "CSM"}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-zinc-700">
                        {user.accountCount} accounts
                      </td>
                      <td className="px-5 py-3 text-zinc-700">
                        {user.totalArr}
                      </td>
                      <td className="px-5 py-3">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700">
                          <span>{user.avgHealth}%</span>
                          <span
                            className={`w-2 h-2 rounded-full ${
                              user.avgHealth >= 70
                                ? "bg-emerald-500"
                                : user.avgHealth >= 40
                                ? "bg-amber-500"
                                : "bg-rose-500"
                            }`}
                          />
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <button
                            onClick={() => {
                              setResetModal({
                                open: true,
                                userId: user.id,
                                userName: user.name,
                              });
                              setNewPassword("");
                              setResetError("");
                              setResetSuccess("");
                            }}
                            className="p-1.5 text-zinc-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Reset Password"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openEdit(user)}
                            className="p-1.5 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-lg transition-colors"
                            title="Edit"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(user.id)}
                            className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Add/Edit User Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-zinc-900">
                {mode === "create" ? "Add New User" : "Edit User"}
              </h2>
              <button
                onClick={closeModal}
                className="p-2 hover:bg-zinc-100 rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-zinc-400" />
              </button>
            </div>

            <form onSubmit={handleSave} className="px-8 py-6 space-y-4">
              {modalError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
                  {modalError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Name
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, name: e.target.value }))
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  placeholder="Jane Doe"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, email: e.target.value }))
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  placeholder="jane@company.com"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Role
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: "csm", label: "CSM" },
                    { value: "admin", label: "Admin" },
                  ].map((role) => (
                    <button
                      key={role.value}
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          role: role.value as "admin" | "csm",
                        }))
                      }
                      className={`py-2.5 rounded-xl text-xs font-semibold border ${
                        form.role === role.value
                          ? "bg-zinc-900 text-white border-zinc-900"
                          : "bg-zinc-50 text-zinc-600 border-zinc-200 hover:bg-zinc-100"
                      }`}
                    >
                      {role.label}
                    </button>
                  ))}
                </div>
              </div>

              {mode === "create" || showPasswordField ? (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    {mode === "create"
                      ? "Password"
                      : "New Password (optional)"}
                  </label>
                  <input
                    type="password"
                    value={form.password}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, password: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900"
                    placeholder={
                      mode === "create"
                        ? "Minimum 6 characters"
                        : "Leave blank to keep current password"
                    }
                    required={mode === "create"}
                  />
                </div>
              ) : mode === "edit" ? (
                <button
                  type="button"
                  onClick={() => setShowPasswordField(true)}
                  className="text-xs text-zinc-500 hover:text-zinc-700 underline"
                >
                  Set a new password for this user
                </button>
              ) : null}

              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2.5 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2.5 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-700 disabled:opacity-50"
                >
                  {saving
                    ? mode === "create"
                      ? "Creating..."
                      : "Saving..."
                    : mode === "create"
                    ? "Create User"
                    : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetModal.open && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            {/* Header */}
            <div className="flex items-center gap-3 mb-6">
              <div className="p-2 bg-blue-50 rounded-xl">
                <KeyRound className="w-5 h-5 text-blue-600" />
              </div>
              <div>
                <h2 className="text-base font-bold text-zinc-900">
                  Reset Password
                </h2>
                <p className="text-xs text-zinc-500">
                  Setting new password for{" "}
                  <span className="font-semibold">
                    {resetModal.userName}
                  </span>
                </p>
              </div>
            </div>

            {resetError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-600 text-sm">
                {resetError}
              </div>
            )}
            {resetSuccess && (
              <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-xl text-green-600 text-sm">
                {resetSuccess}
              </div>
            )}

            {/* New Password Input */}
            <div className="mb-5">
              <label className="block text-sm font-medium text-zinc-700 mb-1.5">
                New Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-4 py-3 pr-10 border border-zinc-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  placeholder="Min. 6 characters"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Buttons */}
            <div className="flex gap-3">
              <button
                onClick={() => {
                  setResetModal({ open: false, userId: "", userName: "" });
                  setNewPassword("");
                  setResetError("");
                }}
                className="flex-1 py-3 rounded-xl border border-zinc-200 text-sm font-medium text-zinc-600 hover:bg-zinc-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleResetPassword}
                disabled={resetLoading}
                className="flex-1 py-3 rounded-xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-700 transition-colors disabled:opacity-50"
              >
                {resetLoading ? "Resetting..." : "Reset Password"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
