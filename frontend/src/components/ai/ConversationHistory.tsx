'use client';
/**
 * ARTIC AI — Conversation History Panel (7-day rolling)
 * Shows past conversations grouped by date.
 * User can click to continue a conversation.
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { aiHistoryApi } from '@/lib/api';
import { MessageCircle, Trash2, FileText, Search, X, Clock } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

interface ConversationHistoryProps {
  currentConvId?: string;
  onSelectConversation: (id: string, title: string) => void;
  onClose: () => void;
}

function groupByDate(convs: any[]) {
  const now = new Date();
  const today = now.toDateString();
  const yesterday = new Date(now.getTime() - 86400000).toDateString();

  const groups: Record<string, any[]> = {};
  for (const c of convs) {
    const d = new Date(c.lastActivityAt);
    let label = d.toDateString();
    if (label === today)     label = 'Today';
    else if (label === yesterday) label = 'Yesterday';
    else label = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    if (!groups[label]) groups[label] = [];
    groups[label].push(c);
  }
  return groups;
}

export function ConversationHistory({ currentConvId, onSelectConversation, onClose }: ConversationHistoryProps) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');

  const { data: convs = [], isLoading } = useQuery({
    queryKey: ['ai-conversations'],
    queryFn: aiHistoryApi.listConversations,
    refetchInterval: 30000,
  });

  const deleteMutation = useMutation({
    mutationFn: aiHistoryApi.deleteConversation,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ai-conversations'] }),
  });

  const filtered = search
    ? (convs as any[]).filter(c => c.title.toLowerCase().includes(search.toLowerCase()))
    : convs as any[];

  const groups = groupByDate(filtered);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700 shrink-0">
        <div className="flex items-center gap-2">
          <Clock size={15} className="text-indigo-500" />
          <p className="text-sm font-semibold text-gray-800 dark:text-white">History</p>
          <span className="text-[10px] text-gray-400 bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded-full">7 days</span>
        </div>
        <button onClick={onClose} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">
          <X size={15} className="text-gray-400" />
        </button>
      </div>

      {/* Search */}
      <div className="px-3 py-2 shrink-0">
        <div className="relative">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search conversations…"
            className="w-full pl-7 pr-3 py-1.5 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:ring-1 focus:ring-indigo-300 dark:text-gray-200"
          />
        </div>
      </div>

      {/* Conversations list */}
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {isLoading ? (
          <div className="space-y-2 p-2">
            {[1,2,3].map(i => <div key={i} className="h-14 bg-gray-100 dark:bg-gray-700 rounded-xl animate-pulse" />)}
          </div>
        ) : Object.keys(groups).length === 0 ? (
          <div className="text-center py-8">
            <MessageCircle size={28} className="mx-auto text-gray-200 dark:text-gray-700 mb-2" />
            <p className="text-xs text-gray-400">{search ? 'No matching conversations' : 'No conversations yet'}</p>
            <p className="text-[10px] text-gray-300 dark:text-gray-600 mt-1">Start a chat to see history here</p>
          </div>
        ) : (
          Object.entries(groups).map(([label, items]) => (
            <div key={label} className="mb-3">
              <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider px-2 py-1">{label}</p>
              <div className="space-y-0.5">
                {items.map((c: any) => (
                  <div key={c.id}
                    className={cn(
                      'group flex items-start gap-2 px-2.5 py-2 rounded-xl cursor-pointer transition',
                      c.id === currentConvId
                        ? 'bg-indigo-50 dark:bg-indigo-900/30'
                        : 'hover:bg-gray-50 dark:hover:bg-gray-800'
                    )}
                    onClick={() => onSelectConversation(c.id, c.title)}
                  >
                    <MessageCircle size={13} className={cn('mt-0.5 shrink-0', c.id === currentConvId ? 'text-indigo-500' : 'text-gray-400')} />
                    <div className="flex-1 min-w-0">
                      <p className={cn('text-xs font-medium truncate', c.id === currentConvId ? 'text-indigo-700 dark:text-indigo-300' : 'text-gray-700 dark:text-gray-300')}>
                        {c.title}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[10px] text-gray-400">
                          {c.messageCount} msg{c.messageCount !== 1 ? 's' : ''}
                        </span>
                        {c.hasDocuments && (
                          <span className="flex items-center gap-0.5 text-[10px] text-indigo-400">
                            <FileText size={9} /> docs
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={e => { e.stopPropagation(); deleteMutation.mutate(c.id); }}
                      className="opacity-0 group-hover:opacity-100 p-1 hover:bg-red-50 dark:hover:bg-red-900/20 rounded text-gray-300 hover:text-red-500 transition"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
