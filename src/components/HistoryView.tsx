import React, { useState } from 'react';
import { MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import type { ConversationThread } from '../types';

interface HistoryViewProps {
  conversations: ConversationThread[];
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  conversations,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
}) => {
  const [query, setQuery] = useState('');

  const filtered = conversations.filter((c) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    if (c.title.toLowerCase().includes(q)) return true;
    return c.messages.some((m) => m.text.toLowerCase().includes(q));
  });

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-white">
              Historial de conversaciones
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Retoma cualquier conversación anterior con su contexto completo o elimina las que ya
              no necesites.
            </p>
          </div>
          <button
            type="button"
            onClick={onNewConversation}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva conversación</span>
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por título o contenido del mensaje..."
            className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536]/80 divide-y divide-slate-100 dark:divide-blue-400/15">
          {filtered.length === 0 ? (
            <div className="p-10 text-center">
              <div className="text-sm font-medium text-slate-900 dark:text-white">
                {conversations.length === 0
                  ? 'Aún no hay conversaciones guardadas'
                  : 'No hay coincidencias para tu búsqueda'}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Inicia una conversación desde Inicio o Chat para guardarla aquí.
              </p>
            </div>
          ) : (
            filtered.map((conv) => {
              const lastMsg = conv.messages[conv.messages.length - 1];
              return (
                <div
                  key={conv.id}
                  className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-blue-950/30 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {conv.title}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                      {lastMsg ? lastMsg.text : 'Conversación vacía'}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                      <span>{conv.messages.length} mensajes</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Actualizado {new Date(conv.updatedAt).toLocaleString('es-ES')}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteConversation(conv.id)}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer shrink-0"
                    aria-label={`Eliminar ${conv.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
