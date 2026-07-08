import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Tag } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';

const DOMPurify = {
  sanitize: (html: string) => String(html || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, ''),
};

export default function KnowledgeBaseArticle() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [article, setArticle] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    const loadArticle = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/knowledge-base/${id}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || 'Article not found');
        if (mounted) {
          setArticle(data);
          setError('');
        }
      } catch (err: any) {
        if (mounted) setError(err?.message || 'Article not found');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    loadArticle();
    return () => { mounted = false; };
  }, [id]);

  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <Link to="/knowledge-base" className="flex items-center gap-3">
            <BrandLogo className="h-10 w-auto object-contain" showPowered={false} />
            <span className="text-sm font-bold text-zinc-500">Knowledge Base</span>
          </Link>
          <button onClick={() => navigate(-1)} className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {loading ? (
          <div className="rounded-3xl border border-zinc-200 bg-white p-8 text-sm text-zinc-500 shadow-sm">Loading article…</div>
        ) : error ? (
          <div className="rounded-3xl border border-rose-200 bg-rose-50 p-8 text-sm text-rose-700 shadow-sm">{error}</div>
        ) : article ? (
          <article className="w-full rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wide text-primary">
              <span>{article.category || 'Uncategorized'}</span>
              <span className="text-zinc-300">•</span>
              <span>{article.visibility || 'internal'}</span>
              <span className="text-zinc-300">•</span>
              <span>{article.status || 'draft'}</span>
            </div>
            <h1 className="mt-3 text-2xl font-black tracking-tight text-zinc-950 sm:text-4xl">{article.title}</h1>
            {article.summary && <p className="mt-3 max-w-3xl text-base text-zinc-600">{article.summary}</p>}
            <div className="mt-5 flex flex-wrap items-center gap-4 border-b border-zinc-100 pb-5 text-sm text-zinc-500">
              <span className="inline-flex flex-col leading-tight sm:flex-row sm:items-center sm:gap-1"><span>👤 {article.authorName || article.authorOrgName}</span>{article.authorOrgName && article.authorOrgName !== article.authorName && <span className="text-xs text-zinc-400 sm:text-sm">({article.authorOrgName})</span>}</span>
              <span className="inline-flex items-center gap-1"><CalendarDays className="h-4 w-4" /> {article.createdAt ? new Date(article.createdAt).toLocaleDateString() : 'Unknown date'}</span>
              {(article.tags || []).map((item: string) => <span key={item} className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-600"><Tag className="h-3 w-3" />{item}</span>)}
            </div>
            <div className="prose prose-zinc mt-6 max-w-none text-zinc-800 [&_img]:my-4 [&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-lg [&_img]:border [&_img]:border-zinc-200"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(article.content) }}
            />
          </article>
        ) : null}
      </main>
    </div>
  );
}
