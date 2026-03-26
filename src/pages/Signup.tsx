import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield } from 'lucide-react';

export default function Signup() {
  const [formData, setFormData] = useState({ name: '', email: '', password: '' });
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, role: 'admin' })
      });
      if (res.ok) {
        navigate('/login');
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to create admin');
      }
    } catch (err) {
      console.error('Error creating admin:', err);
      alert('An error occurred');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-3xl shadow-xl w-full max-w-md border border-zinc-100">
        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center text-white">
            <Shield className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold text-zinc-900">Setup Admin</h1>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            required
            type="text"
            placeholder="Full Name"
            className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl"
            onChange={e => setFormData({...formData, name: e.target.value})}
          />
          <input
            required
            type="email"
            placeholder="Email Address"
            className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl"
            onChange={e => setFormData({...formData, email: e.target.value})}
          />
          <input
            required
            type="password"
            placeholder="Password"
            className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl"
            onChange={e => setFormData({...formData, password: e.target.value})}
          />
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 bg-primary text-white rounded-xl font-bold hover:bg-primary/90"
          >
            {submitting ? 'Creating...' : 'Create Admin'}
          </button>
        </form>
      </div>
    </div>
  );
}
