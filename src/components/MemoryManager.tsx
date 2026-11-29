import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, LogOut, Mail, Pencil, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import type { MemoryItem } from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';

interface MemoryManagerProps {
  memories: MemoryItem[];
  onMemoriesChange: (memories: MemoryItem[]) => void;
  user?: User | null;
  accessToken?: string | null;
  isSigningIn?: boolean;
  authError?: string | null;
  onSignIn?: () => Promise<void>;
  onSignOut?: () => Promise<void>;
  onOpenGmail?: () => void;
}

const CATEGORY_LABELS: Record<MemoryItem['category'], string> = {
  preferencia: 'Preferencia',
  identidad: 'Perfil',
  proyecto: 'Proyecto',
  instruccion: 'Instrucción',
};

export const MemoryManager: React.FC<MemoryManagerProps> = ({
  memories,
  onMemoriesChange,
  user = null,
  accessToken = null,
  isSigningIn = false,
  authError = null,
  onSignIn,
  onSignOut,
  onOpenGmail,
}) => {
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryItem['category']>('preferencia');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || saving) return;
    setError(null);
    setSaving(true);
    try {
      const resp = await fetch('/api/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: content.trim(), category, source: 'manual' }),
      });
      const data = (await resp.json()) as { memory?: MemoryItem; error?: string };
      if (!resp.ok || !data.memory) {
        throw new Error(data.error || 'No se pudo guardar en memoria.');
      }
      onMemoriesChange([data.memory, ...memories]);
      setContent('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar memoria.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: MemoryItem) => {
    try {
      const resp = await fetch(`/api/memory/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !item.active }),
      });
      const data = (await resp.json()) as { memory?: MemoryItem };
      if (resp.ok && data.memory) {
        onMemoriesChange(memories.map((m) => (m.id === item.id ? data.memory! : m)));
      }
    } catch {
      // ignore
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (!editingText.trim()) return;
    try {
      const resp = await fetch(`/api/memory/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editingText.trim() }),
      });
      const data = (await resp.json()) as { memory?: MemoryItem };
      if (resp.ok && data.memory) {
        onMemoriesChange(memories.map((m) => (m.id === id ? data.memory! : m)));
        setEditingId(null);
      }
    } catch {
      // ignore
    }
  };

  const handleDelete = async (id: string) => {
    const resp = await fetch(`/api/memory/${id}`, { method: 'DELETE' });
    if (resp.ok) {
      onMemoriesChange(memories.filter((m) => m.id !== id));
    }
  };

  const handleClearAll = async () => {
    const resp = await fetch('/api/memory', { method: 'DELETE' });
    if (resp.ok) {
      onMemoriesChange([]);
    }
  };

  const activeCount = memories.filter((m) => m.active).length;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100">
              Memoria y Privacidad
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              CHEPE AI solo almacena preferencias cuando tú lo autorizas explícitamente. Puedes
              activar, desactivar, editar o eliminar cualquier dato en todo momento.
            </p>
          </div>
          {memories.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearAll()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Vaciar toda la memoria</span>
            </button>
          )}
        </div>

        {/* Connected Email Account Card */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536]/80 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || user.email || 'Usuario'}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full border border-blue-400/40 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-400/30 flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5 text-blue-600 dark:text-sky-400" />
                </div>
              )}

              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {user ? user.displayName || user.email : 'Cuenta de correo electrónico'}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                  {user
                    ? `${user.email} · ${accessToken ? 'Gmail conectado' : 'Requiere autorizar Gmail'}`
                    : 'Conecta tu cuenta de Google para acceder a Gmail y perfil en Chepe AI.'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(!user || !accessToken) && onSignIn && (
                <GoogleSignInButton
                  onClick={() => void onSignIn()}
                  loading={isSigningIn}
                  label={user ? 'Reconectar Gmail' : 'Sign in with Google'}
                />
              )}

              {user && accessToken && onOpenGmail && (
                <button
                  type="button"
                  onClick={onOpenGmail}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Abrir correo Gmail</span>
                </button>
              )}

              {user && onSignOut && (
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Desconectar</span>
                </button>
              )}
            </div>
          </div>

          {authError && (
            <p className="text-xs text-red-600 dark:text-red-400">{authError}</p>
          )}
        </div>

        {/* Policy notice */}
        <div className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]">
          <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            <strong className="text-slate-900 dark:text-slate-100">
              Control de contexto activo ({activeCount} de {memories.length} activos):
            </strong>{' '}
            Únicamente los elementos marcados como activos se envían como contexto al asistente.
            No se almacenan contraseñas, datos financieros privados ni preferencias sin tu
            confirmación.
          </div>
        </div>

        {/* Add manual memory */}
        <form
          onSubmit={handleAdd}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-3"
        >
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Añadir preferencia autorizada manualmente
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryItem['category'])}
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="preferencia">Preferencia</option>
              <option value="identidad">Perfil</option>
              <option value="proyecto">Proyecto</option>
              <option value="instruccion">Instrucción</option>
            </select>

            <input
              type="text"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Ej. Prefiero respuestas estructuradas con ejemplos prácticos en Python."
              className="flex-1 px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />

            <button
              type="submit"
              disabled={saving || !content.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Guardar</span>
            </button>
          </div>
          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </form>

        {/* Memory List */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y divide-slate-100 dark:divide-slate-800">
          {memories.length === 0 ? (
            <div className="p-10 text-center">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No tienes recuerdos guardados
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Cuando autorices una sugerencia en el chat o agregues una instrucción arriba,
                aparecerá aquí para que puedas gestionarla.
              </p>
            </div>
          ) : (
            memories.map((item) => (
              <div
                key={item.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {CATEGORY_LABELS[item.category]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {item.source === 'chat_authorized'
                        ? 'Autorizado en chat'
                        : 'Añadido manualmente'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {new Date(item.authorizedAt).toLocaleDateString('es-ES')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.active ? 'Activo' : 'Pausado'}</span>
                  </div>

                  {editingId === item.id ? (
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="text"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-blue-500 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(item.id)}
                        className="p-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                        aria-label="Guardar cambio"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                        aria-label="Cancelar edición"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <p
                      className={`mt-1 text-sm ${
                        item.active
                          ? 'text-slate-900 dark:text-slate-100'
                          : 'text-slate-400 dark:text-slate-500 line-through'
                      }`}
                    >
                      {item.content}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(item)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      item.active
                        ? 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        : 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300'
                    }`}
                  >
                    {item.active ? 'Pausar' : 'Activar'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(item.id);
                      setEditingText(item.content);
                    }}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    aria-label="Editar memoria"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    aria-label="Eliminar memoria"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
