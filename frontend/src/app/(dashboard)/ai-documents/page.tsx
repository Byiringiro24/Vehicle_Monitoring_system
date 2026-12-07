'use client';
/**
 * My AI Documents — persistent library of AI-generated files + learned facts
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { aiHistoryApi } from '@/lib/api';
import {
  FileText, FileSpreadsheet, FileImage, Download, Trash2,
  Search, Loader2, Brain, BookOpen, Plus, Globe, Wifi, WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import toast from 'react-hot-toast';

// ─── Tab type ─────────────────────────────────────────────────────────────────
type Tab = 'documents' | 'facts' | 'search';

// ─── Format helpers ───────────────────────────────────────────────────────────
const FORMAT_ICONS: Record<string, React.ReactNode> = {
  pdf:   <FileText size={18} className="text-red-500" />,
  docx:  <FileText size={18} className="text-blue-500" />,
  xlsx:  <FileSpreadsheet size={18} className="text-green-500" />,
  csv:   <FileText size={18} className="text-teal-500" />,
  png:   <FileImage size={18} className="text-purple-500" />,
  jpg:   <FileImage size={18} className="text-purple-500" />,
  pptx:  <FileText size={18} className="text-orange-500" />,
};

const FORMAT_COLORS: Record<string, string> = {
  pdf:   'bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300',
  docx:  'bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300',
  xlsx:  'bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-300',
  csv:   'bg-teal-50 dark:bg-teal-950/30 text-teal-700 dark:text-teal-300',
  pptx:  'bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300',
  png:   'bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300',
  jpg:   'bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300',
};

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ─── Documents tab ────────────────────────────────────────────────────────────
function DocumentsTab() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [formatFilter, setFormatFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [downloading, setDownloading] = useState<string | null>(null);

  const { data: docs = [], isLoading } = useQuery({
    queryKey: ['ai-documents'],
    queryFn: aiHistoryApi.listDocuments,
    refetchInterval: 60000,
  });

  const deleteMutation = useMutation({
    mutationFn: aiHistoryApi.deleteDocument,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ai-documents'] }); toast.success('Document removed'); },
    onError: () => toast.error('Failed to remove document'),
  });

  const handleDownload = async (doc: any) => {
    setDownloading(doc.id);
    try {
      const r = await aiHistoryApi.downloadDocument(doc.id);
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a'); a.href = url; a.download = doc.originalFilename; a.click();
      URL.revokeObjectURL(url);
    } catch { toast.error('Download failed'); }
    finally { setDownloading(null); }
  };

  const allDocs = docs as any[];
  const formats = Array.from(new Set(allDocs.map((d: any) => d.format)));
  const categories = Array.from(new Set(allDocs.map((d: any) => d.category)));

  const filtered = allDocs.filter((d: any) => {
    if (formatFilter !== 'all' && d.format !== formatFilter) return false;
    if (catFilter   !== 'all' && d.category !== catFilter)   return false;
    if (search && !d.title.toLowerCase().includes(search.toLowerCase()) &&
        !d.originalFilename.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-4 shadow-sm">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search documents…"
              className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300" />
          </div>
          {formats.length > 1 && (
            <div className="flex gap-1">
              {['all', ...formats].map(f => (
                <button key={f} onClick={() => setFormatFilter(f)}
                  className={cn('px-3 py-1.5 text-xs font-medium rounded-lg transition',
                    formatFilter === f ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600')}>
                  {f === 'all' ? 'All formats' : f.toUpperCase()}
                </button>
              ))}
            </div>
          )}
          {categories.length > 1 && (
            <div className="flex gap-1">
              {['all', ...categories].map(c => (
                <button key={c} onClick={() => setCatFilter(c)}
                  className={cn('px-3 py-1.5 text-xs font-medium rounded-lg transition capitalize',
                    catFilter === c ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600')}>
                  {c === 'all' ? 'All types' : c}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[1,2,3,4,5,6].map(i => <div key={i} className="h-28 bg-gray-100 dark:bg-gray-800 rounded-2xl animate-pulse" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 py-16 text-center">
          <FileText size={40} className="mx-auto text-gray-200 dark:text-gray-700 mb-3" />
          <p className="font-semibold text-gray-500 dark:text-gray-400">
            {search || formatFilter !== 'all' || catFilter !== 'all' ? 'No documents match your filter' : 'No AI documents yet'}
          </p>
          <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
            Ask ARTIC AI to generate a report, contract or statement — it will appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((doc: any) => (
            <div key={doc.id} className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm p-4 flex flex-col gap-3 hover:shadow-md transition">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 bg-gray-50 dark:bg-gray-700 rounded-xl flex items-center justify-center shrink-0">
                  {FORMAT_ICONS[doc.format] ?? <FileText size={18} className="text-gray-400" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-200 leading-tight truncate">{doc.title}</p>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5 truncate">{doc.originalFilename}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={cn('text-[10px] font-bold px-1.5 py-0.5 rounded-md uppercase', FORMAT_COLORS[doc.format] ?? 'bg-gray-100 text-gray-500')}>
                  {doc.format}
                </span>
                <span className="text-[10px] text-gray-400 dark:text-gray-500 capitalize">{doc.category}</span>
                <span className="text-[10px] text-gray-400 dark:text-gray-500 ml-auto">{fileSize(doc.fileSize)}</span>
              </div>
              <p className="text-[11px] text-gray-400 dark:text-gray-500">
                {new Date(doc.createdAt).toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' })}
              </p>
              <div className="flex items-center gap-2 mt-auto">
                <button onClick={() => handleDownload(doc)} disabled={downloading === doc.id}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-xl transition disabled:opacity-60">
                  {downloading === doc.id ? <><Loader2 size={12} className="animate-spin" /> Downloading…</> : <><Download size={12} /> Download</>}
                </button>
                <button onClick={() => deleteMutation.mutate(doc.id)}
                  className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Learned Facts tab ────────────────────────────────────────────────────────
function FactsTab() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('');

  const { data: facts = [], isLoading } = useQuery({
    queryKey: ['ai-facts'],
    queryFn: aiHistoryApi.listFacts,
    refetchInterval: 30000,
  });

  const addMutation = useMutation({
    mutationFn: () => aiHistoryApi.addFact(title, content, category || undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ai-facts'] });
      toast.success('Fact saved — AI will use it in future responses');
      setTitle(''); setContent(''); setCategory(''); setShowAdd(false);
    },
    onError: () => toast.error('Failed to save fact'),
  });

  const deleteMutation = useMutation({
    mutationFn: aiHistoryApi.deleteFact,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ai-facts'] }); toast.success('Fact removed'); },
    onError: () => toast.error('Failed to remove fact'),
  });

  const allFacts = facts as any[];
  const filtered = allFacts.filter(f =>
    !search ||
    f.title?.toLowerCase().includes(search.toLowerCase()) ||
    f.content?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      {/* Top bar */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search facts…"
            className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300" />
        </div>
        <button onClick={() => setShowAdd(v => !v)}
          className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl transition">
          <Plus size={14} /> Add fact
        </button>
      </div>

      {/* Add form */}
      {showAdd && (
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-indigo-200 dark:border-indigo-800 p-5 shadow-sm space-y-3">
          <p className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
            <Brain size={15} className="text-indigo-500" /> Teach the AI a new fact
          </p>
          <p className="text-xs text-gray-400 dark:text-gray-500">
            You can also type <code className="bg-gray-100 dark:bg-gray-700 px-1 rounded">learn this: ...</code> directly in the AI chat.
          </p>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Short title (e.g. Company fuel price)"
            className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300" />
          <textarea value={content} onChange={e => setContent(e.target.value)} placeholder="The fact content the AI should learn…" rows={3}
            className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300 resize-none" />
          <input value={category} onChange={e => setCategory(e.target.value)} placeholder="Category (optional, e.g. finance, fleet, policy)"
            className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300" />
          <div className="flex gap-2">
            <button onClick={() => addMutation.mutate()} disabled={!title.trim() || !content.trim() || addMutation.isPending}
              className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl transition disabled:opacity-60">
              {addMutation.isPending ? <><Loader2 size={13} className="animate-spin" /> Saving…</> : 'Save fact'}
            </button>
            <button onClick={() => setShowAdd(false)}
              className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* How-to hint */}
      {!showAdd && (
        <div className="bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900 rounded-2xl p-4 flex gap-3">
          <Brain size={18} className="text-indigo-500 shrink-0 mt-0.5" />
          <div className="text-sm text-indigo-700 dark:text-indigo-300">
            <p className="font-semibold mb-0.5">Teach AI from chat</p>
            <p className="text-xs opacity-80">
              In the AI chat, type <strong>learn this: [your fact]</strong> or <strong>correct answer: [correction]</strong> and ARTIC AI will remember it for future conversations.
            </p>
          </div>
        </div>
      )}

      {/* Facts list */}
      {isLoading ? (
        <div className="space-y-2">
          {[1,2,3].map(i => <div key={i} className="h-20 bg-gray-100 dark:bg-gray-800 rounded-2xl animate-pulse" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 py-16 text-center">
          <BookOpen size={36} className="mx-auto text-gray-200 dark:text-gray-700 mb-3" />
          <p className="font-semibold text-gray-500 dark:text-gray-400">
            {search ? 'No facts match your search' : 'No learned facts yet'}
          </p>
          <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
            Teach the AI by typing <span className="font-mono text-xs bg-gray-100 dark:bg-gray-700 px-1 rounded">learn this: ...</span> in chat.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((fact: any) => (
            <div key={fact.id} className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm p-4 flex gap-3 hover:shadow-md transition group">
              <Brain size={16} className="text-indigo-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">{fact.title}</p>
                  {fact.category && (
                    <span className="text-[10px] px-1.5 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-md font-medium capitalize">
                      {fact.category}
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed line-clamp-3">{fact.content}</p>
                <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1.5">
                  {new Date(fact.createdAt ?? fact.updatedAt).toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' })}
                  {fact.learnedFrom && <span className="ml-2 opacity-70">via {fact.learnedFrom}</span>}
                </p>
              </div>
              <button onClick={() => deleteMutation.mutate(fact.id)}
                className="opacity-0 group-hover:opacity-100 p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition shrink-0 self-start">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Search status tab ────────────────────────────────────────────────────────
function SearchStatusTab() {
  const { data: status, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['ai-search-status'],
    queryFn: aiHistoryApi.searchStatus,
    refetchInterval: 60000,
  });

  const s = status as any;

  return (
    <div className="space-y-4 max-w-2xl">
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <p className="font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
            <Globe size={16} className="text-indigo-500" /> Web Search Engines
          </p>
          <button onClick={() => refetch()} disabled={isFetching}
            className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50">
            {isFetching ? 'Checking…' : 'Refresh'}
          </button>
        </div>

        {isLoading ? (
          <div className="space-y-2">{[1,2,3].map(i => <div key={i} className="h-12 bg-gray-100 dark:bg-gray-700 rounded-xl animate-pulse" />)}</div>
        ) : !s ? (
          <p className="text-sm text-gray-400">Could not load search status.</p>
        ) : (
          <div className="space-y-2">
            {/* DuckDuckGo */}
            <StatusRow
              name="DuckDuckGo Instant Answer"
              available={s.duckduckgo}
              note="Free · No API key required · Best for factual queries"
            />
            {/* Wikipedia */}
            <StatusRow
              name="Wikipedia REST API"
              available={s.wikipedia}
              note="Free · No API key required · Best for encyclopedic knowledge"
            />
            {/* Serper */}
            <StatusRow
              name="Serper.dev (Google Results)"
              available={s.serper}
              note={s.serper ? 'API key configured — full Google search enabled' : 'Optional · Set SERPER_API_KEY in backend .env to enable'}
            />
          </div>
        )}
      </div>

      <div className="bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900 rounded-2xl p-4 flex gap-3">
        <Globe size={18} className="text-indigo-500 shrink-0 mt-0.5" />
        <div className="text-sm text-indigo-700 dark:text-indigo-300">
          <p className="font-semibold mb-0.5">How web search works</p>
          <ul className="text-xs opacity-80 space-y-0.5 list-disc list-inside">
            <li>ARTIC AI automatically searches the web for general knowledge questions</li>
            <li>Fleet, driver, and finance data questions use your database — never web search</li>
            <li>Search results are cached for 10 minutes to save bandwidth</li>
            <li>Rate limited to 1 search every 2 seconds per organization</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function StatusRow({ name, available, note }: { name: string; available: boolean; note: string }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
      {available
        ? <Wifi size={15} className="text-green-500 shrink-0" />
        : <WifiOff size={15} className="text-gray-300 dark:text-gray-600 shrink-0" />}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-700 dark:text-gray-300">{name}</p>
        <p className="text-[11px] text-gray-400 dark:text-gray-500">{note}</p>
      </div>
      <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full',
        available ? 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-400 dark:text-gray-500')}>
        {available ? 'Online' : 'Offline'}
      </span>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function AiDocumentsPage() {
  const [activeTab, setActiveTab] = useState<Tab>('documents');

  const { data: docs = [] } = useQuery({ queryKey: ['ai-documents'], queryFn: aiHistoryApi.listDocuments });
  const { data: facts = [] } = useQuery({ queryKey: ['ai-facts'], queryFn: aiHistoryApi.listFacts });

  const TABS: { key: Tab; label: string; icon: React.ReactNode; count?: number }[] = [
    { key: 'documents', label: 'Documents',     icon: <FileText size={15} />, count: (docs as any[]).length },
    { key: 'facts',     label: 'Learned Facts', icon: <Brain size={15} />,    count: (facts as any[]).length },
    { key: 'search',    label: 'Web Search',    icon: <Globe size={15} /> },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">AI Knowledge Base</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
          Generated documents, learned facts, and web search settings
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 p-1 rounded-2xl w-fit">
        {TABS.map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)}
            className={cn(
              'flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl transition',
              activeTab === tab.key
                ? 'bg-white dark:bg-gray-700 text-indigo-600 dark:text-indigo-400 shadow-sm'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
            )}>
            {tab.icon}
            {tab.label}
            {tab.count !== undefined && tab.count > 0 && (
              <span className={cn('text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center',
                activeTab === tab.key ? 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400'
                                      : 'bg-gray-200 dark:bg-gray-700 text-gray-500')}>
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {activeTab === 'documents' && <DocumentsTab />}
      {activeTab === 'facts'     && <FactsTab />}
      {activeTab === 'search'    && <SearchStatusTab />}
    </div>
  );
}
