import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Loader2,
  Mail,
  RefreshCw,
  Reply,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import { MarkdownRenderer } from './MarkdownRenderer';

interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  unread?: boolean;
}

interface GmailMessageDetail {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
  body: string;
}

interface GmailPanelProps {
  user: User | null;
  accessToken: string | null;
  isSigningIn: boolean;
  onSignIn: () => Promise<void>;
}

export const GmailPanel: React.FC<GmailPanelProps> = ({
  user,
  accessToken,
  isSigningIn,
  onSignIn,
}) => {
  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedMsg, setSelectedMsg] = useState<GmailMessageDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [summaryText, setSummaryText] = useState('');
  const [summarizing, setSummarizing] = useState(false);

  // Composer state
  const [composeOpen, setComposeOpen] = useState(false);
  const [toEmail, setToEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendSuccess, setSendSuccess] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const fetchMessages = async (searchQuery?: string) => {
    if (!accessToken) return;
    setListError(null);
    setLoadingList(true);
    try {
      const q = (searchQuery ?? query).trim();
      const url = `/api/gmail/messages?maxResults=12${q ? `&q=${encodeURIComponent(q)}` : ''}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = (await resp.json()) as {
        messages?: GmailMessageSummary[];
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || 'No se pudo cargar tu bandeja de Gmail.');
      }
      setMessages(data.messages ?? []);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Error al consultar Gmail.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    if (accessToken) {
      void fetchMessages('');
    } else {
      setMessages([]);
      setSelectedMsg(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const handleOpenMessage = async (id: string) => {
    if (!accessToken) return;
    setLoadingDetail(true);
    setSummaryText('');
    setListError(null);
    try {
      const resp = await fetch(`/api/gmail/messages/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = (await resp.json()) as GmailMessageDetail & { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'No se pudo leer el correo.');
      }
      setSelectedMsg(data);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Error al abrir el correo.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSummarize = async () => {
    if (!selectedMsg || summarizing) return;
    setSummarizing(true);
    try {
      const resp = await fetch('/api/gmail/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: selectedMsg.subject,
          from: selectedMsg.from,
          body: selectedMsg.body,
        }),
      });
      const data = (await resp.json()) as { summary?: string; error?: string };
      if (!resp.ok || !data.summary) {
        throw new Error(data.error || 'No se pudo resumir el correo.');
      }
      setSummaryText(data.summary);
    } catch (err) {
      setSummaryText(
        err instanceof Error ? `Error: ${err.message}` : 'No se pudo generar el resumen.'
      );
    } finally {
      setSummarizing(false);
    }
  };

  const handleConfirmSend = async () => {
    if (!accessToken || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const resp = await fetch('/api/gmail/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ to: toEmail, subject, body }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'No se pudo enviar el correo.');
      }
      setConfirmSendOpen(false);
      setComposeOpen(false);
      setToEmail('');
      setSubject('');
      setBody('');
      setSendSuccess('Correo enviado correctamente mediante Gmail.');
      setTimeout(() => setSendSuccess(null), 4000);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Error al enviar correo.');
    } finally {
      setSending(false);
    }
  };

  if (!accessToken) {
    return (
      <div className="p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536]/80 text-center max-w-xl mx-auto space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-400/30 flex items-center justify-center mx-auto">
          <Mail className="w-6 h-6 text-blue-600 dark:text-sky-400" />
        </div>
        <div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
            Conecta tu cuenta de correo electrónico (Gmail)
          </h3>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {user?.email
              ? `Sesión detectada (${user.email}). Autoriza el acceso temporal a Gmail para consultar mensajes, resumir correos con Chepe AI y redactar envíos con tu confirmación.`
              : 'Inicia sesión con tu cuenta de Google para consultar tu bandeja de Gmail, resumir correos con Chepe AI y enviar mensajes con confirmación explícita.'}
          </p>
        </div>
        <div className="pt-1 flex justify-center">
          <GoogleSignInButton
            onClick={() => void onSignIn()}
            loading={isSigningIn}
            label={user ? 'Autorizar acceso a Gmail' : 'Sign in with Google'}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536]/80">
        <div className="flex items-center gap-2.5 min-w-0">
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || user.email || 'Usuario'}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full border border-blue-400/40 shrink-0"
            />
          ) : (
            <Mail className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">Cuenta conectada</div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {user?.email || 'Gmail conectado'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void fetchMessages();
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar en Gmail..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={loadingList}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Actualizar bandeja"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setSendError(null);
              setComposeOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Redactar correo</span>
          </button>
        </div>
      </div>

      {sendSuccess && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/40 text-xs sm:text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{sendSuccess}</span>
        </div>
      )}

      {listError && (
        <div className="px-4 py-2.5 rounded-xl border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {listError}
        </div>
      )}

      {/* Inbox + Reader */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536]/80 divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
          {loadingList && messages.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Cargando correos...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No se encontraron correos para esta búsqueda.
            </div>
          ) : (
            messages.map((msg) => {
              const active = selectedMsg?.id === msg.id;
              return (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => void handleOpenMessage(msg.id)}
                  className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-50/90 dark:bg-blue-900/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {msg.from.replace(/<[^>]+>/g, '').trim() || msg.from}
                    </span>
                    {msg.unread && (
                      <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" title="No leído" />
                    )}
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    {msg.subject}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                    {msg.snippet}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7 p-5 rounded-xl border border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536]/80 min-h-[340px]">
          {loadingDetail ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Abriendo correo...</span>
            </div>
          ) : !selectedMsg ? (
            <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400">
              Selecciona un correo de la lista para leerlo, resumirlo con Chepe AI o responderlo.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="min-w-0">
                  <h4 className="text-base font-semibold text-slate-900 dark:text-white">
                    {selectedMsg.subject}
                  </h4>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 break-all">
                    De: {selectedMsg.from}
                  </div>
                  {selectedMsg.date && (
                    <div className="text-[11px] text-slate-400 mt-0.5">{selectedMsg.date}</div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={summarizing}
                    onClick={() => void handleSummarize()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-500/40 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer"
                  >
                    {summarizing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Resumir con Chepe AI</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const match = selectedMsg.from.match(/<([^>]+)>/);
                      setToEmail(match ? match[1] : selectedMsg.from);
                      setSubject(
                        selectedMsg.subject.toLowerCase().startsWith('re:')
                          ? selectedMsg.subject
                          : `Re: ${selectedMsg.subject}`
                      );
                      setBody('');
                      setSendError(null);
                      setComposeOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:opacity-90 cursor-pointer"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span>Responder</span>
                  </button>
                </div>
              </div>

              {summaryText && (
                <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-500/30 bg-blue-50/70 dark:bg-blue-950/40">
                  <div className="text-xs font-semibold text-blue-700 dark:text-sky-300 mb-1.5">
                    Resumen inteligente de Chepe AI
                  </div>
                  <MarkdownRenderer content={summaryText} />
                </div>
              )}

              <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed max-h-[340px] overflow-y-auto">
                {selectedMsg.body}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Compose Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-blue-400/30 bg-white dark:bg-[#091536] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-semibold text-slate-900 dark:text-white">
                Redactar correo por Gmail
              </h4>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Cerrar redacción"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Para
                </label>
                <input
                  type="email"
                  value={toEmail}
                  onChange={(e) => setToEmail(e.target.value)}
                  placeholder="destinatario@ejemplo.com"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Asunto
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Asunto del mensaje"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Mensaje
                </label>
                <textarea
                  rows={5}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Escribe tu correo..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {sendError && (
              <div className="p-2.5 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {sendError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!toEmail.trim() || !subject.trim() || !body.trim()}
                onClick={() => setConfirmSendOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Revisar y enviar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Explicit Send Confirmation Dialog */}
      {confirmSendOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-amber-300 dark:border-amber-500/40 bg-white dark:bg-[#091536] p-5 space-y-4 shadow-2xl">
            <h4 className="text-base font-semibold text-slate-900 dark:text-white">
              ¿Confirmar envío de correo electrónico?
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Se enviará este mensaje desde tu cuenta conectada (<strong>{user?.email}</strong>):
            </p>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div>
                <strong>Para:</strong> {toEmail}
              </div>
              <div>
                <strong>Asunto:</strong> {subject}
              </div>
              <div className="pt-1 text-slate-600 dark:text-slate-300 line-clamp-4 whitespace-pre-wrap">
                {body}
              </div>
            </div>

            {sendError && (
              <div className="p-2.5 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {sendError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => setConfirmSendOpen(false)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleConfirmSend()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {sending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{sending ? 'Enviando...' : 'Confirmar y enviar'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
