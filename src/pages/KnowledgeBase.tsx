import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Download, Edit, FileText, ImagePlus, Search, Upload, X } from 'lucide-react';
import { useAuth } from '../auth';

type ArticleForm = {
  id?: string;
  title: string;
  summary: string;
  content: string;
  category: string;
  tags: string;
  status: string;
  visibility: string;
};

const emptyForm: ArticleForm = {
  title: '',
  summary: '',
  content: '',
  category: 'Product',
  tags: '',
  status: 'draft',
  visibility: 'internal',
};

const DOMPurify = {
  sanitize: (html: string) => String(html || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, ''),
};

export default function KnowledgeBase() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [articles, setArticles] = useState<any[]>([]);
  const [meta, setMeta] = useState<any>({ categories: [], tags: [] });
  const [kbConfig, setKbConfig] = useState<any>({ categories: [], tags: [] });
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [tag, setTag] = useState('all');
  const [status, setStatus] = useState('all');
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [expandedArticle, setExpandedArticle] = useState<any>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<ArticleForm>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [attachments, setAttachments] = useState<any[]>([]);
  const [error, setError] = useState('');
  const isAdmin = user?.role === 'admin';

  const load = async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (category !== 'all') params.set('category', category);
    if (tag !== 'all') params.set('tag', tag);
    if (status !== 'all') params.set('status', status);
    try {
      const [articleRes, metaRes, configRes] = await Promise.all([
        fetch(`/api/knowledge-base?${params.toString()}`),
        fetch('/api/knowledge-base/meta'),
        fetch('/api/knowledge-base/config'),
      ]);
      const articleData = await articleRes.json();
      const metaData = await metaRes.json();
      const configData = await configRes.json().catch(() => ({}));
      if (!articleRes.ok) throw new Error(articleData?.error || 'Failed to load knowledge base');
      setArticles(Array.isArray(articleData) ? articleData : []);
      setMeta(metaData || { categories: [], tags: [] });
      if (configRes.ok) setKbConfig(configData || { categories: [], tags: [] });
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Unable to load knowledge base');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [category, tag, status]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
      if (query.trim().length < 2) return setSuggestions([]);
      fetch(`/api/knowledge-base/suggest?q=${encodeURIComponent(query.trim())}`)
        .then((res) => res.json())
        .then((data) => setSuggestions(Array.isArray(data) ? data : []))
        .catch(() => setSuggestions([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const uniqueNames = (items: string[]) => {
    const seen = new Set<string>();
    return (items || []).map((item) => String(item || '').trim()).filter((item) => {
      const key = item.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const categoryOptions = uniqueNames([...(kbConfig.categories || []), ...(meta.categories || [])]);
  const tagOptions = uniqueNames([...(kbConfig.tags || []), ...(meta.tags || [])]);

  const editArticle = (article: any) => {
    setSelected(article);
    setIsModalOpen(true);
    setForm({
      id: article.id,
      title: article.title || article.question || '',
      summary: article.summary || '',
      content: article.content || article.answer || '',
      category: article.category || 'Product',
      tags: (article.tags || []).join(', '),
      status: article.status || 'draft',
      visibility: article.visibility || 'internal',
    });
    setAttachments(article.attachments || []);
    setAttachmentIds((article.attachments || []).map((item: any) => item.id));
  };

  const resetForm = () => {
    setSelected(null);
    setForm(emptyForm);
    setAttachments([]);
    setAttachmentIds([]);
    setIsModalOpen(false);
  };

  const uploadImage = async (file: File) => {
    const allowed = ['image/png', 'image/jpg', 'image/jpeg', 'image/webp'];
    if (file.size > 5 * 1024 * 1024) return setError('File exceeds 5MB limit');
    if (!allowed.includes(file.type)) return setError('Unsupported file type');
    setUploading(true);
    setError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/knowledge-base/attachments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ articleId: form.id || null, fileName: file.name, fileSize: file.size, mimeType: file.type, dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Upload failed, please retry');
      setAttachments((current) => [...current, data]);
      setAttachmentIds((current) => [...current, data.id]);
      setForm((current) => ({ ...current, content: `${current.content}\n<p><img src="${data.fileUrl}" alt="${data.fileName}" style="max-width:100%;height:auto;border-radius:8px;" /></p>` }));
    } catch (err: any) {
      setError(err?.message || 'Upload failed, please retry');
    } finally {
      setUploading(false);
    }
  };

  const handleFiles = (files: FileList | File[]) => {
    Array.from(files).filter((file) => file.type.startsWith('image/')).forEach(uploadImage);
  };

  const removeAttachment = async (attachment: any) => {
    setAttachments((current) => current.filter((item) => item.id !== attachment.id));
    setAttachmentIds((current) => current.filter((id) => id !== attachment.id));
    setForm((current) => ({ ...current, content: current.content.replace(new RegExp(`<p><img src="${attachment.fileUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]* /></p>`, 'g'), '') }));
    await fetch(`/api/knowledge-base/attachments/${attachment.id}`, { method: 'DELETE' }).catch(() => undefined);
  };

  const saveArticle = async (nextStatus?: 'draft' | 'published') => {
    if (!form.title.trim() || !form.content.trim()) return setError('Title and content are required.');
    setSaving(true);
    const payload = { ...form, status: nextStatus || form.status, tags: form.tags.split(',').map((item) => item.trim()).filter(Boolean), attachmentIds };
    const res = await fetch(form.id ? `/api/knowledge-base/${form.id}` : '/api/knowledge-base', {
      method: form.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(data?.reason || data?.error || 'Failed to save article');
    resetForm();
    load();
  };

  const openNewArticle = () => {
    setSelected(null);
    setForm(emptyForm);
    setAttachments([]);
    setAttachmentIds([]);
    setIsModalOpen(true);
  };

  const exportArticles = (format: 'json' | 'csv') => {
    const rows = articles.map((article) => ({
      Title: article.title,
      Category: article.category,
      Tags: (article.tags || []).join('; '),
      Visibility: article.visibility,
      Status: article.status,
      Content: article.content,
      CreatedDate: article.createdAt,
    }));
    const body = format === 'json'
      ? JSON.stringify(rows, null, 2)
      : [Object.keys(rows[0] || { Title: '', Category: '', Tags: '', Visibility: '', Status: '', Content: '', CreatedDate: '' }).join(','), ...rows.map((row) => Object.values(row).map((value) => `"${String(value || '').replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([body], { type: format === 'json' ? 'application/json' : 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `knowledge-base.${format}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importArticles = async (file: File) => {
    const text = await file.text();
    const rows = file.name.toLowerCase().endsWith('.json')
      ? JSON.parse(text)
      : text.split(/\r?\n/).filter(Boolean).slice(1).map((line) => {
        const cols = line.match(/("[^"]*(?:""[^"]*)*"|[^,]+)/g)?.map((col) => col.replace(/^"|"$/g, '').replace(/""/g, '"')) || [];
        return { Title: cols[0], Summary: cols[1], Category: cols[2], Tags: cols[3], Visibility: cols[4], Status: cols[5], Content: cols[6] };
      });
    let created = 0;
    for (const row of rows) {
      const payload = {
        title: row.Title || row.title,
        summary: row.Summary || row.summary || '',
        category: row.Category || row.category,
        tags: String(row.Tags || row.tags || '').split(/[;,]/).map((item) => item.trim()).filter(Boolean),
        visibility: String(row.Visibility || row.visibility || 'internal').toLowerCase(),
        status: String(row.Status || row.status || 'draft').toLowerCase(),
        content: row.Content || row.content,
      };
      if (!payload.title || !payload.content) continue;
      const res = await fetch('/api/knowledge-base', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (res.ok) created += 1;
    }
    setError(created ? `Imported ${created} article${created === 1 ? '' : 's'}.` : 'No articles imported. Check categories, tags, and required fields.');
    load();
  };

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(articles.length / pageSize));
  const pagedArticles = articles.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Resource Center</p>
          <h1 className="text-3xl font-bold text-zinc-900">Knowledge Base</h1>
          <p className="mt-1 max-w-2xl text-sm text-zinc-500">Manage internal and customer-facing articles with categories, tags, images, import, and export.</p>
        </div>
        {isAdmin && <button onClick={openNewArticle} className="rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white">+ New Article</button>}
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      <section className="sticky top-16 z-10 rounded-2xl border border-zinc-200 bg-white/95 p-4 shadow-sm backdrop-blur lg:top-4">
        <div className="grid gap-3 lg:grid-cols-[1fr_auto_auto_auto]">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400" />
            <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Search by title, category, or tags…" className="w-full rounded-2xl border border-zinc-200 bg-zinc-50 py-3 pl-12 pr-4 text-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/20" />
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 lg:contents">
            <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} className="min-w-44 rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="all">All categories</option>{categoryOptions.map((item: string) => <option key={item} value={item}>{item}</option>)}</select>
            <select value={tag} onChange={(e) => { setTag(e.target.value); setPage(1); }} className="min-w-36 rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="all">All tags</option>{tagOptions.map((item: string) => <option key={item} value={item}>{item}</option>)}</select>
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="min-w-36 rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="all">All statuses</option><option value="draft">Draft</option><option value="published">Published</option></select>
          </div>
        </div>
        {isAdmin && <div className="mt-4 flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-semibold hover:bg-zinc-50"><Upload className="h-4 w-4" /> Import CSV/JSON<input type="file" accept=".csv,.json" className="hidden" onChange={(e) => e.target.files?.[0] && importArticles(e.target.files[0])} /></label>
          <button onClick={() => exportArticles('csv')} className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-semibold hover:bg-zinc-50"><Download className="h-4 w-4" /> Export CSV</button>
          <button onClick={() => exportArticles('json')} className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-semibold hover:bg-zinc-50"><Download className="h-4 w-4" /> Export JSON</button>
        </div>}
      </section>

      <section className="space-y-3 lg:hidden">
        {loading ? <p className="rounded-2xl border border-zinc-200 bg-white p-6 text-sm text-zinc-500">Loading articles…</p> : pagedArticles.length === 0 ? <p className="rounded-2xl border border-zinc-200 bg-white p-6 text-sm text-zinc-500">No articles match your filters.</p> : pagedArticles.map((article) => (
          <article key={article.id} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            <button onClick={() => navigate(`/knowledge-base/${article.id}`)} className="block w-full text-left">
              <h2 className="text-lg font-bold leading-snug text-zinc-900">{article.title}</h2>
              <p className="mt-2 line-clamp-3 text-sm leading-6 text-zinc-500">{article.summary || String(article.content || '').replace(/<[^>]*>/g, ' ').slice(0, 180)}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">{(article.tags || []).map((item: string) => <span key={item} className="rounded-full bg-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-600">#{item}</span>)}</div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-zinc-500"><span>{article.category}</span><span>•</span><span>{article.status}</span><span>•</span><span>{article.visibility}</span></div>
            </button>
            {isAdmin && <button onClick={() => editArticle(article)} className="mt-3 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-bold text-zinc-600 hover:bg-zinc-50">Edit article</button>}
          </article>
        ))}
      </section>

      <section className="hidden overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm lg:block">
        <div className="grid grid-cols-12 gap-3 border-b border-zinc-100 bg-zinc-50 px-4 py-3 text-xs font-bold uppercase tracking-wide text-zinc-500">
          <div className="col-span-5">Title</div><div className="col-span-2">Category</div><div className="col-span-1">Status</div><div className="col-span-2">Visibility</div><div className="col-span-1">Updated</div><div className="col-span-1 text-right">Actions</div>
        </div>
        {loading ? <p className="p-6 text-sm text-zinc-500">Loading articles…</p> : pagedArticles.length === 0 ? <p className="p-6 text-sm text-zinc-500">No articles match your filters.</p> : pagedArticles.map((article) => (
          <div key={article.id} className="border-b border-zinc-100 px-4 py-4 last:border-0">
            <div className="grid grid-cols-12 items-start gap-3">
              <button onClick={() => navigate(`/knowledge-base/${article.id}`)} className="col-span-5 text-left">
                <p className="truncate font-bold text-zinc-900 hover:text-primary">{article.title}</p>
                <p className="mt-1 line-clamp-1 text-xs text-zinc-500">{article.summary || String(article.content || '').replace(/<[^>]*>/g, ' ').slice(0, 140)}</p>
                <div className="mt-2 flex flex-wrap gap-1">{(article.tags || []).map((item: string) => <span key={item} className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">#{item}</span>)}</div>
              </button>
              <div className="col-span-2 text-sm text-zinc-600">{article.category}</div>
              <div className="col-span-1 text-xs font-bold uppercase text-emerald-700">{article.status}</div>
              <div className="col-span-2 text-sm text-zinc-600">{article.visibility}</div>
              <div className="col-span-1 text-xs text-zinc-500">{article.updatedAt ? new Date(article.updatedAt).toLocaleDateString() : '—'}</div>
              <div className="col-span-1 text-right">{isAdmin && <button onClick={() => editArticle(article)} className="inline-flex rounded-lg border border-zinc-200 p-2 hover:bg-zinc-50"><Edit className="h-4 w-4" /></button>}</div>
            </div>
          </div>
        ))}
      </section>

      <div className="flex items-center justify-between text-sm text-zinc-500">
        <span>Page {page} of {totalPages}</span>
        <div className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-zinc-200 px-3 py-2 disabled:opacity-40">Previous</button><button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="rounded-lg border border-zinc-200 px-3 py-2 disabled:opacity-40">Next</button></div>
      </div>

      {isModalOpen && isAdmin && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4"><h2 className="text-xl font-bold text-zinc-900">{selected ? 'Edit Article' : 'New Article'}</h2><button onClick={resetForm} className="rounded-full p-2 hover:bg-zinc-100"><X className="h-5 w-5" /></button></div>
          <div className="space-y-4 p-6">
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Article title" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
            <textarea value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} placeholder="Short summary" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
            <div className="grid gap-3 md:grid-cols-3"><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="">Category</option>{categoryOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select><select value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="internal">Internal</option><option value="customer">Customer</option><option value="both">Both</option></select><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="draft">Draft</option><option value="published">Published</option></select></div>
            <div className="rounded-xl border border-zinc-200 p-3"><p className="mb-2 text-xs font-bold uppercase tracking-wide text-zinc-500">Tags</p><div className="flex flex-wrap gap-2">{tagOptions.map((option) => { const selectedTags = form.tags.split(',').map((item) => item.trim()).filter(Boolean); const checked = selectedTags.includes(option); return <label key={option} className="flex items-center gap-1 rounded-full bg-zinc-50 px-2 py-1 text-xs font-semibold text-zinc-600"><input type="checkbox" checked={checked} onChange={() => { const next = checked ? selectedTags.filter((item) => item !== option) : [...selectedTags, option]; setForm({ ...form, tags: next.join(', ') }); }} />{option}</label>; })}</div></div>
            <div onDrop={(e) => { e.preventDefault(); handleFiles(e.dataTransfer.files); }} onDragOver={(e) => e.preventDefault()} onPaste={(e) => handleFiles(Array.from(e.clipboardData.files))} className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-3">
              <div className="mb-2 flex items-center justify-between gap-2 text-xs text-zinc-500"><span className="flex items-center gap-1"><ImagePlus className="h-4 w-4" /> Drag images here, paste screenshots, or upload PNG/JPG/WEBP up to 5MB.</span><label className="cursor-pointer rounded-lg bg-white px-3 py-1.5 font-bold text-primary shadow-sm">Upload Image<input type="file" accept="image/png,image/jpeg,image/jpg,image/webp" className="hidden" onChange={(e) => e.target.files && handleFiles(e.target.files)} /></label></div>
              <textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="Write article content. Uploaded images are embedded automatically." className="min-h-52 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm" />
              {uploading && <p className="mt-2 text-xs font-semibold text-primary">Uploading image…</p>}
              {attachments.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{attachments.map((attachment) => <span key={attachment.id} className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-semibold text-zinc-600">{attachment.fileName}<button onClick={() => removeAttachment(attachment)} className="text-zinc-400 hover:text-rose-600"><X className="h-3 w-3" /></button></span>)}</div>}
            </div>
            <div className="flex justify-end gap-2"><button onClick={resetForm} className="rounded-xl border border-zinc-200 px-4 py-3 text-sm font-bold">Cancel</button><button onClick={() => saveArticle('draft')} disabled={saving} className="rounded-xl border border-zinc-200 px-4 py-3 text-sm font-bold">Save Draft</button><button onClick={() => saveArticle('published')} disabled={saving} className="rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white">Publish</button></div>
          </div>
        </div>
      </div>}
    </div>
  );
}
