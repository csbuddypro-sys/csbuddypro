import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Eye, FileText, FolderTree, Search, Sparkles, Tags, Clock, TrendingUp, ImagePlus, X } from 'lucide-react';
import { useAuth } from '../auth';

type ArticleForm = {
  id?: string;
  title: string;
  summary: string;
  content: string;
  category: string;
  subcategory: string;
  sectionName: string;
  tags: string;
  status: string;
  visibility: string;
};

const emptyForm: ArticleForm = {
  title: '',
  summary: '',
  content: '',
  category: 'Product',
  subcategory: 'Onboarding',
  sectionName: '',
  tags: '',
  status: 'draft',
  visibility: 'internal',
};

export default function KnowledgeBase() {
  const { user } = useAuth();
  const [articles, setArticles] = useState<any[]>([]);
  const [meta, setMeta] = useState<any>({ categories: [], tags: [], sections: [] });
  const [kbConfig, setKbConfig] = useState<any>({ categories: [], subcategories: [], sections: [], tags: [] });
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [tag, setTag] = useState('all');
  const [status, setStatus] = useState('all');
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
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
      setMeta(metaData || { categories: [], tags: [], sections: [] });
      if (configRes.ok) setKbConfig(configData || { categories: [], subcategories: [], sections: [], tags: [] });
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

  const popularArticles = useMemo(() => [...articles].sort((a, b) => Number(b.views || 0) - Number(a.views || 0)).slice(0, 5), [articles]);
  const recentArticles = useMemo(() => [...articles].sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()).slice(0, 5), [articles]);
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
  const subcategoryOptions = uniqueNames([...(kbConfig.subcategories || []), ...(meta.subcategories || [])]);
  const sectionOptions = uniqueNames([...(kbConfig.sections || []), ...(meta.sectionNames || [])]);
  const tagOptions = uniqueNames([...(kbConfig.tags || []), ...(meta.tags || [])]);


  const editArticle = (article: any) => {
    setSelected(article);
    setForm({
      id: article.id,
      title: article.title || article.question || '',
      summary: article.summary || '',
      content: article.content || article.answer || '',
      category: article.category || 'Product',
      subcategory: article.subcategory || '',
      sectionName: article.sectionName || '',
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
      setForm((current) => ({
        ...current,
        content: `${current.content}\n<p><img src="${data.fileUrl}" alt="${data.fileName}" style="max-width:100%;height:auto;border-radius:12px;" /></p>`,
      }));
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

  const saveArticle = async () => {
    if (!form.title.trim() || !form.content.trim()) return setError('Title and content are required.');
    setSaving(true);
    const payload = {
      ...form,
      tags: form.tags.split(',').map((item) => item.trim()).filter(Boolean),
      attachmentIds,
    };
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

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Resource Center</p>
          <h1 className="text-3xl font-bold text-zinc-900">Knowledge Base</h1>
          <p className="mt-1 max-w-2xl text-sm text-zinc-500">Search SOPs, playbooks, product guides, and troubleshooting articles in one internal resource center.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs text-zinc-500">
          <span className="rounded-full bg-white border border-zinc-200 px-3 py-1">{articles.length} visible articles</span>
          <span className="rounded-full bg-white border border-zinc-200 px-3 py-1">{meta.categories?.length || 0} categories</span>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search articles, tags, categories, and content…" className="w-full rounded-2xl border border-zinc-200 bg-zinc-50 py-4 pl-12 pr-4 text-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/20" />
          {suggestions.length > 0 && (
            <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl">
              {suggestions.map((suggestion) => (
                <button key={suggestion.id} onClick={() => { setQuery(suggestion.title); setSuggestions([]); }} className="block w-full px-4 py-3 text-left text-sm hover:bg-zinc-50">
                  <span className="font-semibold text-zinc-900">{suggestion.title}</span>
                  <span className="ml-2 text-xs text-zinc-500">{suggestion.category}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm">
            <option value="all">All categories</option>
            {(categoryOptions.length ? categoryOptions : meta.categories || []).map((item: string) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={tag} onChange={(e) => setTag(e.target.value)} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm">
            <option value="all">All tags</option>
            {(tagOptions.length ? tagOptions : meta.tags || []).map((item: string) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm">
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="review">Review</option>
            <option value="published">Published</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[280px_1fr_360px]">
        <aside className="space-y-4">
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900"><FolderTree className="h-4 w-4 text-primary" /> Categories</h2>
            <div className="mt-3 space-y-3">
              {(categoryOptions.length ? categoryOptions.map((cat) => ({ category: cat, subcategories: subcategoryOptions })) : (meta.sections || [])).map((section: any) => (
                <div key={section.category}>
                  <button onClick={() => setCategory(section.category)} className="text-sm font-semibold text-zinc-800 hover:text-primary">{section.category}</button>
                  <div className="mt-1 space-y-1 pl-3">
                    {section.subcategories?.map((sub: string) => <button key={sub} onClick={() => setCategory(sub)} className="block text-left text-xs text-zinc-500 hover:text-primary">{sub}</button>)}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900"><Tags className="h-4 w-4 text-primary" /> Quick Tags</h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {(tagOptions.length ? tagOptions : meta.tags || []).slice(0, 16).map((item: string) => <button key={item} onClick={() => setTag(item)} className="rounded-full bg-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-600 hover:bg-primary/10 hover:text-primary">{item}</button>)}
            </div>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900"><Sparkles className="h-4 w-4 text-primary" /> Shortcuts</h2>
            <div className="mt-3 grid gap-2">
              {subcategoryOptions.slice(0, 6).map((item) => <button key={item} onClick={() => setCategory(item)} className="rounded-xl border border-zinc-100 px-3 py-2 text-left text-xs font-semibold text-zinc-600 hover:border-primary/20 hover:bg-primary/5">{item}</button>)}
            </div>
          </div>
        </aside>

        <main className="space-y-4">
          {loading ? <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-sm text-zinc-500">Loading articles…</div> : articles.length === 0 ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500">No articles match your search.</div>
          ) : articles.map((article) => (
            <article key={article.id} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:shadow-md">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">{article.category}</span>
                    {article.subcategory && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-500">{article.subcategory}</span>}
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700">{article.status}</span>
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase text-blue-700">{article.visibility}</span>
                  </div>
                  <h2 className="mt-3 break-words text-xl font-bold text-zinc-900">{article.title}</h2>
                  <p className="mt-2 text-sm text-zinc-600">{article.summary || String(article.content || '').replace(/<[^>]*>/g, ' ').slice(0, 220)}</p>
                </div>
                {isAdmin && <button onClick={() => editArticle(article)} className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-bold hover:bg-zinc-50">Edit</button>}
              </div>
              <div className="prose prose-sm mt-4 max-w-none rounded-xl bg-zinc-50 p-4 text-zinc-700" dangerouslySetInnerHTML={{ __html: article.content }} />
              {article.attachments?.length > 0 && <div className="mt-3 grid grid-cols-2 gap-2">{article.attachments.map((attachment: any) => <img key={attachment.id} src={attachment.fileUrl} alt={attachment.fileName} className="max-h-40 rounded-xl border border-zinc-200 object-cover" />)}</div>}
              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                <span className="flex items-center gap-1"><BookOpen className="h-3.5 w-3.5" /> {article.category}</span>
                <span className="flex items-center gap-1"><Eye className="h-3.5 w-3.5" /> {article.attachments?.length || 0} images</span>
                <span>By {article.authorName}</span>
                {(article.tags || []).map((item: string) => <button key={item} onClick={() => setTag(item)} className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-zinc-600">#{item}</button>)}
              </div>
            </article>
          ))}
        </main>

        <aside className="space-y-4">
          {isAdmin && (
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
              <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900"><FileText className="h-5 w-5 text-primary" /> {form.id ? 'Edit Article' : 'New Article'}</h2>
              <div className="mt-4 space-y-3">
                <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Article title" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                <textarea value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} placeholder="Short summary" className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                <div className="grid grid-cols-2 gap-2">
                  <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value, subcategory: '', sectionName: '' })} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm">
                    <option value="">Select category</option>
                    {categoryOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                  <select value={form.subcategory} onChange={(e) => setForm({ ...form, subcategory: e.target.value, sectionName: '' })} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm">
                    <option value="">Select subcategory</option>
                    {subcategoryOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </div>
                <select value={form.sectionName} onChange={(e) => setForm({ ...form, sectionName: e.target.value })} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm">
                  <option value="">Select section</option>
                  {sectionOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
                <div className="rounded-xl border border-zinc-200 p-3">
                  <p className="mb-2 text-xs font-bold uppercase tracking-wide text-zinc-500">Tags</p>
                  <div className="flex flex-wrap gap-2">
                    {tagOptions.map((option) => {
                      const selectedTags = form.tags.split(',').map((item) => item.trim()).filter(Boolean);
                      const checked = selectedTags.includes(option);
                      return (
                        <label key={option} className="flex items-center gap-1 rounded-full bg-zinc-50 px-2 py-1 text-xs font-semibold text-zinc-600">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = checked ? selectedTags.filter((item) => item !== option) : [...selectedTags, option];
                              setForm({ ...form, tags: next.join(', ') });
                            }}
                          />
                          {option}
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm">
                    <option value="draft">Draft</option>
                    <option value="review">Review</option>
                    <option value="published">Published</option>
                    <option value="archived">Archived</option>
                  </select>
                  <select value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm">
                    <option value="internal">Internal Only</option>
                    <option value="customer">Customer Only</option>
                    <option value="both">Both</option>
                  </select>
                </div>
                <div
                  onDrop={(e) => { e.preventDefault(); handleFiles(e.dataTransfer.files); }}
                  onDragOver={(e) => e.preventDefault()}
                  onPaste={(e) => handleFiles(Array.from(e.clipboardData.files))}
                  className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-3"
                >
                  <div className="mb-2 flex items-center justify-between gap-2 text-xs text-zinc-500">
                    <span className="flex items-center gap-1"><ImagePlus className="h-4 w-4" /> Drag images here, paste screenshots, or upload PNG/JPG/WEBP up to 5MB.</span>
                    <label className="cursor-pointer rounded-lg bg-white px-3 py-1.5 font-bold text-primary shadow-sm">
                      Upload Image
                      <input type="file" accept="image/png,image/jpeg,image/jpg,image/webp" className="hidden" onChange={(e) => e.target.files && handleFiles(e.target.files)} />
                    </label>
                  </div>
                  <textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="Write article content. Use the upload area to embed images automatically." className="min-h-40 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm" />
                  {uploading && <p className="mt-2 text-xs font-semibold text-primary">Uploading image…</p>}
                  {attachments.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{attachments.map((attachment) => (
                    <span key={attachment.id} className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-semibold text-zinc-600">
                      {attachment.fileName}
                      <button onClick={() => removeAttachment(attachment)} className="text-zinc-400 hover:text-rose-600"><X className="h-3 w-3" /></button>
                    </span>
                  ))}</div>}
                </div>
                <div className="flex gap-2">
                  <button onClick={saveArticle} disabled={saving} className="flex-1 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : form.id ? 'Save Version' : 'Create Article'}</button>
                  {form.id && <button onClick={resetForm} className="rounded-xl border border-zinc-200 px-4 py-3 text-sm font-bold">Cancel</button>}
                </div>
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900"><TrendingUp className="h-4 w-4 text-primary" /> Popular Articles</h2>
            <div className="mt-3 space-y-2">{popularArticles.map((article) => <button key={article.id} onClick={() => setQuery(article.title)} className="block w-full rounded-xl bg-zinc-50 px-3 py-2 text-left text-xs font-semibold text-zinc-700 hover:bg-primary/5">{article.title}</button>)}</div>
          </section>
          <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900"><Clock className="h-4 w-4 text-primary" /> Recently Updated</h2>
            <div className="mt-3 space-y-2">{recentArticles.map((article) => <button key={article.id} onClick={() => setQuery(article.title)} className="block w-full rounded-xl bg-zinc-50 px-3 py-2 text-left text-xs font-semibold text-zinc-700 hover:bg-primary/5">{article.title}</button>)}</div>
          </section>
        </aside>
      </div>
    </div>
  );
}
