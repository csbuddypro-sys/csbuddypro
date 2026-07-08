import { ChangeEvent, useEffect, useState } from 'react';
import BrandLogo from '../components/BrandLogo';

const defaultBranding = { companyName: 'CSBuddyPro', logoUrl: '/csbuddypro.svg' };

export default function BrandingSettings() {
  const [companyName, setCompanyName] = useState(defaultBranding.companyName);
  const [logoUrl, setLogoUrl] = useState(defaultBranding.logoUrl);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/branding')
      .then((res) => res.json())
      .then((data) => {
        setCompanyName(data?.companyName || defaultBranding.companyName);
        setLogoUrl(data?.logoUrl || defaultBranding.logoUrl);
      })
      .catch(() => undefined);
  }, []);

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = event.target.files?.[0];
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml'];
    if (!allowed.includes(file.type)) return setError('Invalid format. Upload PNG, JPG, or SVG.');
    if (file.size > 1_000_000) return setError('File size too large. Recommended logo size is 500 x 500 px and under 1 MB.');
    const reader = new FileReader();
    reader.onerror = () => setError('Upload failed. Please retry.');
    reader.onload = () => setLogoUrl(String(reader.result || defaultBranding.logoUrl));
    reader.readAsDataURL(file);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    setMessage('');
    const res = await fetch('/api/admin/branding', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyName, logoUrl }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(data?.error || 'Upload failed. Please retry.');
    setMessage('Branding saved. Changes are now live across platform, login, and portal screens.');
    window.dispatchEvent(new CustomEvent('branding-updated', { detail: data }));
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Platform Configuration</p>
        <h1 className="text-3xl font-bold text-zinc-900">Branding</h1>
        <p className="mt-1 text-sm text-zinc-500">Upload a white-label logo and company name used across the admin platform, login page, and customer portal.</p>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
      {message && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{message}</div>}

      <section className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm space-y-5">
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Company Name</label>
            <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="w-full rounded-xl border border-zinc-200 px-4 py-3 text-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/20" />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Logo Upload</label>
            <input type="file" accept="image/png,image/jpeg,image/svg+xml" onChange={handleFile} className="block w-full rounded-xl border border-zinc-200 px-4 py-3 text-sm" />
            <p className="text-xs text-zinc-500">Recommended size: 500 x 500 px. Supported formats: PNG, JPG, SVG. Max size: 1 MB.</p>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Logo URL or Data Preview</label>
            <textarea value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} className="min-h-24 w-full rounded-xl border border-zinc-200 px-4 py-3 text-xs outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/20" />
          </div>
          <button onClick={save} disabled={saving} className="rounded-xl bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
            {saving ? 'Saving…' : 'Save Branding'}
          </button>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm space-y-5">
          <p className="text-sm font-bold text-zinc-900">Live Preview</p>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
            <img src={logoUrl || defaultBranding.logoUrl} alt="Logo preview" className="h-24 w-24 rounded-xl object-contain bg-white ring-1 ring-zinc-200" />
            <p className="mt-3 font-bold text-zinc-900">{companyName || defaultBranding.companyName}</p>
            <p className="text-xs text-zinc-400">Powered by CSBuddyPro</p>
          </div>
          <div className="rounded-xl border border-zinc-200 p-4">
            <BrandLogo className="h-12 w-12 rounded-lg object-contain" showWordmark showPowered />
          </div>
        </div>
      </section>
    </div>
  );
}
