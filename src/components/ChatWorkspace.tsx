import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Calculator,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Send,
  ShieldCheck,
  Snowflake,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  AttachmentPayload,
  ChatMessage,
  ChepeModelDefinition,
  ConversationThread,
  MemoryItem,
  ThinkingDepth,
  WorkspaceArtifact,
} from '../types';
import { blobToBase64, fileToAttachment, formatBytes } from '../utils/files';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatWorkspaceProps {
  conversation: ConversationThread | null;
  language?: AppLanguage;
  festive?: boolean;
  models?: ChepeModelDefinition[];
  selectedModelId?: string;
  onSelectModelId?: (modelId: string) => void;
  pendingPrompt?: { text: string; attachments: AttachmentPayload[] } | null;
  onClearPendingPrompt?: () => void;
  onNewConversation?: () => void;
  onConversationUpdated: (conv: ConversationThread) => void;
  onMemorySaved: (memory: MemoryItem) => void;
  onOpenArtifact: (artifact: WorkspaceArtifact) => void;
  onOpenLiveVoice?: () => void;
}

const STARTER_PROMPTS = [
  {
    title: 'Análisis profundo y estrategia',
    prompt:
      'Analiza las ventajas y riesgos de migrar una tienda local a comercio electrónico omnicanal y dame un plan de 90 días.',
  },
  {
    title: 'Crear página web interactiva',
    prompt:
      'Crea una página web completa para una cafetería de especialidad con menú filtrable, horarios y formulario de reserva.',
  },
  {
    title: 'Búsqueda web y cálculo financiero',
    prompt:
      'Busca cuál es la tasa de referencia actual en México y calcula cuánto rendirían 50,000 MXN a interés compuesto anual en 3 años.',
  },
  {
    title: 'Preferencias y contexto',
    prompt:
      'Ten en cuenta que soy desarrollador full-stack y prefiero explicaciones técnicas concisas con ejemplos en TypeScript.',
  },
];

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  conversation,
  language = 'es',
  festive = false,
  models = [],
  selectedModelId = 'chepe-1',
  onSelectModelId,
  pendingPrompt,
  onClearPendingPrompt,
  onNewConversation,
  onConversationUpdated,
  onMemorySaved,
  onOpenArtifact,
  onOpenLiveVoice,
}) => {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentPayload[]>([]);
  const [thinkingDepth, setThinkingDepth] = useState<ThinkingDepth>('high');
  const [enableWebSearch, setEnableWebSearch] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [voiceName, setVoiceName] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [isSending, setIsSending] = useState(false);
  const [streamingReply, setStreamingReply] = useState<{
    userText: string;
    userAttachments: AttachmentPayload[];
    assistantText: string;
  } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [resolvingProposalId, setResolvingProposalId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  const messages = conversation?.messages ?? [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending, streamingReply?.assistantText]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => {
    return () => {
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (pendingPrompt && (pendingPrompt.text || pendingPrompt.attachments.length > 0)) {
      const { text, attachments: atts } = pendingPrompt;
      onClearPendingPrompt?.();
      void handleSend(text, atts);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  const stopAudioPlayback = () => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
  };

  const speakWithBrowserFallback = (msgId: string, rawText: string): boolean => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    const clean = rawText
      .replace(/```[\s\S]*?```/g, ' bloque de código ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[#>*_~|-]{2,}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 2000);
    if (!clean) return false;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = language === 'en' ? 'en-US' : 'es-GT';
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find((v) =>
      v.lang.toLowerCase().startsWith(language === 'en' ? 'en' : 'es')
    );
    if (preferred) utterance.voice = preferred;
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    window.speechSynthesis.speak(utterance);
    return true;
  };

  const speakMessage = async (msgId: string, text: string) => {
    if (speakingMsgId === msgId) {
      stopAudioPlayback();
      return;
    }
    stopAudioPlayback();
    setSpeakingMsgId(msgId);

    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName }),
      });
      const data = (await resp.json()) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };
      if (!resp.ok || !data.audioBase64) {
        if (speakWithBrowserFallback(msgId, text)) {
          return;
        }
        throw new Error(data.error || 'No se pudo generar el audio de voz.');
      }

      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      activeAudioRef.current = audio;
      audio.onended = () => {
        setSpeakingMsgId(null);
        activeAudioRef.current = null;
      };
      audio.onerror = () => {
        setSpeakingMsgId(null);
        activeAudioRef.current = null;
      };
      await audio.play();
    } catch (err) {
      if (speakWithBrowserFallback(msgId, text)) {
        return;
      }
      setSpeakingMsgId(null);
      setErrorBanner(err instanceof Error ? err.message : 'Error al reproducir voz.');
    }
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    setErrorBanner(null);
    const list = Array.from(files).slice(0, 5);
    const loaded: AttachmentPayload[] = [];
    for (const f of list) {
      try {
        loaded.push(await fileToAttachment(f));
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'No se pudo cargar el archivo.');
      }
    }
    if (loaded.length > 0) {
      setAttachments((prev) => [...prev, ...loaded].slice(0, 6));
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await handleFilesSelected(files);
    }
  };

  const handleSend = async (
    overrideText?: string,
    overrideAttachments?: AttachmentPayload[]
  ) => {
    const textToSend = (overrideText ?? input).trim();
    const sentAttachments = overrideAttachments ?? [...attachments];
    if ((!textToSend && sentAttachments.length === 0) || isSending) return;

    setErrorBanner(null);
    setIsSending(true);
    setStreamingReply({
      userText: textToSend || `Adjunto: ${sentAttachments.map((a) => a.name).join(', ')}`,
      userAttachments: sentAttachments,
      assistantText: '',
    });
    if (!overrideText) setInput('');
    if (!overrideAttachments) setAttachments([]);

    try {
      const payloadBody = JSON.stringify({
        conversationId: conversation?.id,
        message: textToSend,
        attachments: sentAttachments,
        options: {
          modelId: selectedModelId,
          thinkingDepth,
          enableWebSearch,
          enableTools: true,
          language,
        },
      });

      const sendViaJsonFallback = async (): Promise<boolean> => {
        const fallbackResp = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payloadBody,
        });
        const fallbackData = (await fallbackResp.json().catch(() => ({}))) as {
          conversation?: ConversationThread;
          assistantMessage?: ChatMessage;
          error?: string;
        };
        if (fallbackResp.ok && fallbackData.conversation) {
          setStreamingReply(null);
          onConversationUpdated(fallbackData.conversation);
          if (autoSpeak && fallbackData.assistantMessage?.text) {
            void speakMessage(fallbackData.assistantMessage.id, fallbackData.assistantMessage.text);
          }
          return true;
        }
        if (fallbackResp.status === 404) {
          throw new Error(
            'El servidor API (/api/chat) no responde (404). Si desplegaste en Vercel, verifica que api/index.ts, vercel.json y GEMINI_API_KEY estén desplegados.'
          );
        }
        throw new Error(fallbackData.error || `Error del servidor (${fallbackResp.status}).`);
      };

      const resp = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payloadBody,
      });

      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('text/event-stream') || !resp.body) {
        if (resp.ok || resp.status === 404 || resp.status === 405 || resp.status === 501) {
          await sendViaJsonFallback();
          return;
        }

        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `No se pudo obtener respuesta del servidor (${resp.status}).`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const streamState: {
        finalPayload: {
          conversation?: ConversationThread;
          assistantMessage?: ChatMessage;
        } | null;
        explicitServerError: string | null;
      } = {
        finalPayload: null,
        explicitServerError: null,
      };

      const processRawEvent = (rawEvent: string) => {
        const dataLines = rawEvent
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.replace(/^data:\s*/, ''));
        if (dataLines.length === 0) return;

        const jsonStr = dataLines.join('\n');
        try {
          const evt = JSON.parse(jsonStr) as {
            type?: string;
            text?: string;
            error?: string;
            conversation?: ConversationThread;
            assistantMessage?: ChatMessage;
          };
          if (evt.type === 'delta' && evt.text) {
            setStreamingReply((prev) =>
              prev ? { ...prev, assistantText: prev.assistantText + evt.text } : prev
            );
          } else if (evt.type === 'done') {
            streamState.finalPayload = {
              conversation: evt.conversation,
              assistantMessage: evt.assistantMessage,
            };
          } else if (evt.type === 'error') {
            streamState.explicitServerError = evt.error || 'Error al generar respuesta.';
          }
        } catch {
          // ignore partial or heartbeat chunks
        }
      };

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

          let boundary = buffer.indexOf('\n\n');
          while (boundary !== -1) {
            const rawEvent = buffer.slice(0, boundary).trim();
            buffer = buffer.slice(boundary + 2);
            if (rawEvent) processRawEvent(rawEvent);
            if (streamState.explicitServerError) break;
            boundary = buffer.indexOf('\n\n');
          }
          if (streamState.explicitServerError) break;
        }
        if (!streamState.explicitServerError && buffer.trim()) {
          processRawEvent(buffer.trim());
        }
      } catch {
        // Stream aborted/interrupted at transport level; allow JSON fallback below
      }

      if (streamState.explicitServerError) {
        throw new Error(streamState.explicitServerError);
      }

      if (!streamState.finalPayload?.conversation) {
        await sendViaJsonFallback();
        return;
      }

      setStreamingReply(null);
      onConversationUpdated(streamState.finalPayload.conversation);

      if (autoSpeak && streamState.finalPayload.assistantMessage?.text) {
        void speakMessage(
          streamState.finalPayload.assistantMessage.id,
          streamState.finalPayload.assistantMessage.text
        );
      }
    } catch (err) {
      setStreamingReply(null);
      setErrorBanner(err instanceof Error ? err.message : 'Error al enviar el mensaje.');
      if (!overrideText && textToSend) setInput(textToSend);
      if (sentAttachments.length > 0) setAttachments(sentAttachments);
    } finally {
      setIsSending(false);
    }
  };

  const toggleVoiceRecording = async () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    setErrorBanner(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      const mimeType = recorder.mimeType || preferredMime || 'audio/webm';
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 300) return;

        setIsTranscribing(true);
        try {
          const base64 = await blobToBase64(blob);
          const resp = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64: base64, mimeType }),
          });
          const data = (await resp.json()) as { text?: string; error?: string };
          if (!resp.ok) throw new Error(data.error || 'Error al transcribir audio.');
          const transcript = (data.text ?? '').trim();
          if (transcript) {
            if (autoSpeak) {
              await handleSend(transcript);
            } else {
              setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
            }
          }
        } catch (err) {
          setErrorBanner(err instanceof Error ? err.message : 'No se pudo transcribir la voz.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      const inIframe = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();
      setErrorBanner(
        inIframe
          ? 'La vista previa integrada bloqueó el micrófono del sitio aunque Chrome tenga permiso. Abre la app en una pestaña nueva o usa el micrófono de tu teclado.'
          : 'No se pudo acceder al micrófono. Revisa el permiso del sitio en Chrome (ícono junto a la URL).'
      );
    }
  };

  const handleResolveProposal = async (
    messageId: string,
    proposalId: string,
    decision: 'approved' | 'rejected'
  ) => {
    if (!conversation) return;
    setResolvingProposalId(proposalId);
    try {
      const resp = await fetch('/api/memory/proposal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: conversation.id,
          messageId,
          proposalId,
          decision,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        status?: 'approved' | 'rejected';
        savedMemory?: MemoryItem;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'No se pudo actualizar la propuesta.');
      }

      if (data.savedMemory) {
        onMemorySaved(data.savedMemory);
      }

      const updatedConv: ConversationThread = {
        ...conversation,
        messages: conversation.messages.map((m) => {
          if (m.id !== messageId || !m.memoryProposals) return m;
          return {
            ...m,
            memoryProposals: m.memoryProposals.map((p) =>
              p.id === proposalId ? { ...p, status: decision } : p
            ),
          };
        }),
      };
      onConversationUpdated(updatedConv);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Error al guardar preferencia.');
    } finally {
      setResolvingProposalId(null);
    }
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="flex flex-col h-full min-h-0"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files?.length) {
          void handleFilesSelected(e.dataTransfer.files);
        }
      }}
    >
      {/* Workspace Control Strip */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-2.5 border-b backdrop-blur-md ${
          festive
            ? 'border-slate-200 dark:border-emerald-400/20 bg-white/85 dark:bg-[#051816]/85'
            : 'border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0F172A]/80'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {onNewConversation && (
            <button
              type="button"
              onClick={onNewConversation}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                festive
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-blue-400'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuevo chat</span>
            </button>
          )}

          {models.length > 0 && onSelectModelId && (
            <select
              value={selectedModelId}
              onChange={(e) => {
                const nextId = e.target.value;
                onSelectModelId(nextId);
                const found = models.find((m) => m.id === nextId);
                if (found) {
                  setThinkingDepth(found.reasoningDepth);
                }
              }}
              aria-label="Modelo de Chepe AI"
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                festive
                  ? 'border-amber-500/35 bg-white dark:bg-[#07221E] text-slate-800 dark:text-amber-100'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
              }`}
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          )}

          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Razonamiento
          </span>
          <div
            className={`flex items-center p-0.5 rounded-lg ${
              festive ? 'bg-slate-100 dark:bg-[#092420]' : 'bg-slate-100 dark:bg-slate-800'
            }`}
          >
            {(
              [
                { id: 'low', label: 'Rápido' },
                { id: 'high', label: 'Equilibrado' },
                { id: 'xhigh', label: 'Profundo' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setThinkingDepth(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  thinkingDepth === opt.id
                    ? festive
                      ? 'bg-white dark:bg-emerald-700 text-slate-900 dark:text-white shadow-sm'
                      : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenLiveVoice && (
            <button
              type="button"
              onClick={onOpenLiveVoice}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                festive
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20'
                  : 'border-cyan-500/40 bg-cyan-500/10 text-blue-700 dark:text-cyan-300 hover:bg-cyan-500/20'
              }`}
            >
              <AudioLines className="w-3.5 h-3.5" />
              <span>Chat de voz</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setEnableWebSearch((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              enableWebSearch
                ? festive
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Búsqueda web {enableWebSearch ? 'activa' : 'inactiva'}</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoSpeak((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              autoSpeak
                ? festive
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Conversación por voz</span>
          </button>

          <select
            value={voiceName}
            onChange={(e) =>
              setVoiceName(e.target.value as 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr')
            }
            aria-label="Voz de lectura"
            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
              festive
                ? 'border-slate-200 dark:border-emerald-400/25 bg-white dark:bg-[#07221E] text-slate-700 dark:text-slate-200'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
            }`}
          >
            <option value="Kore">Voz Kore</option>
            <option value="Zephyr">Voz Zephyr</option>
            <option value="Puck">Voz Puck</option>
            <option value="Charon">Voz Charon</option>
            <option value="Fenrir">Voz Fenrir</option>
          </select>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        {messages.length === 0 && !streamingReply ? (
          <div className="max-w-3xl mx-auto py-8 sm:py-12">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-amber-300 mb-2">
              {festive && (
                <>
                  <Snowflake className="w-3.5 h-3.5" />
                  <span>Modo Navideño Profesional</span>
                </>
              )}
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
              ¿En qué trabajamos hoy?
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              Puedo razonar sobre problemas complejos, analizar imágenes, PDFs y capturas, buscar
              información actualizada en la web, calcular con precisión matemática, generar código o
              conversar por voz en español.
            </p>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => void handleSend(item.prompt)}
                  className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    festive
                      ? 'border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#061D1A]/90 hover:border-amber-500/60 dark:hover:border-amber-400/50'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-blue-400 dark:hover:border-blue-600'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {item.prompt}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 mb-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {isUser ? 'Tú' : 'CHEPE AI'}
                    </span>
                    {!isUser && msg.modelId && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {models.find((m) => m.id === msg.modelId)?.name || msg.modelId}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {new Date(msg.createdAt).toLocaleTimeString('es-ES', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {!isUser && msg.usedWebSearch && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Búsqueda web</span>
                      </>
                    )}
                  </div>

                  {isUser ? (
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-white text-sm leading-relaxed shadow-sm ${
                        festive
                          ? 'bg-emerald-800 dark:bg-emerald-700'
                          : 'bg-slate-900 dark:bg-blue-600'
                      }`}
                    >
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap gap-2">
                          {msg.attachments.map((att) => (
                            <div
                              key={att.id}
                              className="flex items-center gap-2 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs"
                            >
                              {att.previewUrl ? (
                                <img
                                  src={att.previewUrl}
                                  alt={att.name}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 object-cover rounded"
                                />
                              ) : (
                                <FileText className="w-4 h-4 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="truncate max-w-[160px] font-medium">{att.name}</div>
                                <div className="text-[11px] opacity-80 tabular-nums">
                                  {formatBytes(att.size)}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="whitespace-pre-wrap">{msg.text}</div>
                    </div>
                  ) : (
                    <div
                      className={`w-full rounded-xl border px-4 sm:px-5 py-4 ${
                        festive
                          ? 'border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#061D1A]/90'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]'
                      }`}
                    >
                      {/* Tool executions trace */}
                      {msg.toolLogs && msg.toolLogs.length > 0 && (
                        <div className="mb-3 space-y-1.5 pb-3 border-b border-slate-100 dark:border-white/10">
                          {msg.toolLogs
                            .filter((t) => t.name === 'calculate_math')
                            .map((t, idx) => (
                              <div
                                key={`${msg.id}_calc_${idx}`}
                                className="flex items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-300"
                              >
                                <Calculator
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    festive
                                      ? 'text-emerald-600 dark:text-amber-300'
                                      : 'text-blue-600 dark:text-blue-400'
                                  }`}
                                />
                                <span>
                                  {String(t.input.expression ?? '')} ={' '}
                                  <strong className="text-slate-900 dark:text-white">
                                    {String(t.output.result ?? t.output.error ?? '')}
                                  </strong>
                                </span>
                              </div>
                            ))}
                        </div>
                      )}

                      <MarkdownRenderer content={msg.text} />

                      {/* Artifact button */}
                      {msg.artifact && (
                        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/10 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {msg.artifact.title}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              Entregable interactivo · {msg.artifact.language}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenArtifact(msg.artifact!)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-lg text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              festive
                                ? 'bg-emerald-700 hover:bg-emerald-800'
                                : 'bg-blue-600 hover:bg-blue-700'
                            }`}
                          >
                            Abrir vista previa
                          </button>
                        </div>
                      )}

                      {/* Memory authorization proposals */}
                      {msg.memoryProposals && msg.memoryProposals.length > 0 && (
                        <div className="mt-4 space-y-2.5">
                          {msg.memoryProposals.map((prop) => (
                            <div
                              key={prop.id}
                              className="p-3.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-black/20"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                                    <ShieldCheck
                                      className={`w-4 h-4 shrink-0 ${
                                        festive
                                          ? 'text-emerald-600 dark:text-amber-300'
                                          : 'text-blue-600 dark:text-blue-400'
                                      }`}
                                    />
                                    <span>Solicitud para recordar en memoria</span>
                                  </div>
                                  <p className="mt-1 text-sm text-slate-800 dark:text-slate-200">
                                    {prop.content}
                                  </p>
                                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                    {prop.category} · {prop.reason}
                                  </p>
                                </div>
                              </div>

                              <div className="mt-3 flex items-center gap-2">
                                {prop.status === 'pending' ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={resolvingProposalId === prop.id}
                                      onClick={() =>
                                        void handleResolveProposal(msg.id, prop.id, 'approved')
                                      }
                                      className={`px-3 py-1.5 text-xs font-medium rounded-lg text-white disabled:opacity-50 transition-colors cursor-pointer ${
                                        festive
                                          ? 'bg-emerald-700 hover:bg-emerald-800'
                                          : 'bg-blue-600 hover:bg-blue-700'
                                      }`}
                                    >
                                      Autorizar y guardar
                                    </button>
                                    <button
                                      type="button"
                                      disabled={resolvingProposalId === prop.id}
                                      onClick={() =>
                                        void handleResolveProposal(msg.id, prop.id, 'rejected')
                                      }
                                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-50 transition-colors cursor-pointer"
                                    >
                                      No guardar
                                    </button>
                                  </>
                                ) : (
                                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                                    {prop.status === 'approved'
                                      ? 'Guardado con tu autorización'
                                      : 'Descartado por el usuario'}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Grounding web sources */}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/10">
                          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                            Fuentes consultadas en la web
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.sources.map((src, idx) => (
                              <a
                                key={`${src.uri}_${idx}`}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-white/15 text-xs text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-amber-300 transition-colors max-w-[260px]"
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span className="truncate">{src.title}</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Message Actions */}
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-white/10 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg.id, msg.text)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedMsgId === msg.id ? 'Copiado' : 'Copiar'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void speakMessage(msg.id, msg.text)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          {speakingMsgId === msg.id ? (
                            <Square
                              className={`w-3.5 h-3.5 ${
                                festive
                                  ? 'text-emerald-600 dark:text-amber-300'
                                  : 'text-blue-600 dark:text-blue-400'
                              }`}
                            />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span>{speakingMsgId === msg.id ? 'Detener voz' : 'Escuchar'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {streamingReply && (
              <div className="space-y-6">
                <div className="flex flex-col items-end">
                  <div className="flex items-center gap-2 mb-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Tú</span>
                  </div>
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-white text-sm leading-relaxed shadow-sm ${
                      festive
                        ? 'bg-emerald-800 dark:bg-emerald-700'
                        : 'bg-slate-900 dark:bg-blue-600'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{streamingReply.userText}</div>
                  </div>
                </div>

                <div className="flex flex-col items-start">
                  <div className="flex items-center gap-2 mb-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">CHEPE AI</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {models.find((m) => m.id === selectedModelId)?.name || selectedModelId}
                    </span>
                  </div>
                  <div
                    className={`w-full rounded-xl border px-4 sm:px-5 py-4 ${
                      festive
                        ? 'border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#061D1A]/90'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]'
                    }`}
                  >
                    {streamingReply.assistantText ? (
                      <MarkdownRenderer content={streamingReply.assistantText} />
                    ) : (
                      <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-400">
                        <Loader2
                          className={`w-4 h-4 animate-spin ${
                            festive
                              ? 'text-emerald-600 dark:text-amber-300'
                              : 'text-blue-600 dark:text-blue-400'
                          }`}
                        />
                        <span>CHEPE AI está escribiendo...</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {isSending && !streamingReply && (
              <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-400 py-2">
                <Loader2
                  className={`w-4 h-4 animate-spin ${
                    festive ? 'text-emerald-600 dark:text-amber-300' : 'text-blue-600 dark:text-blue-400'
                  }`}
                />
                <span>CHEPE AI está analizando y preparando su respuesta...</span>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Error banner */}
      {errorBanner && (
        <div className="mx-4 sm:mx-6 mb-2 px-4 py-2.5 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs sm:text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="p-1 rounded hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer"
            aria-label="Cerrar error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Composer */}
      <div
        className={`px-4 sm:px-6 pb-4 pt-2 border-t ${
          festive
            ? 'border-slate-200 dark:border-emerald-400/20 bg-white/95 dark:bg-[#051816]/95'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]'
        }`}
      >
        <div className="max-w-3xl mx-auto">
          {attachments.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-black/30 px-2.5 py-1.5 text-xs"
                >
                  {att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 object-cover rounded"
                    />
                  ) : (
                    <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate max-w-[150px] font-medium text-slate-800 dark:text-slate-200">
                      {att.name}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {formatBytes(att.size)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    aria-label={`Quitar ${att.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div
            className={`flex items-end gap-2 rounded-xl border p-2 transition-colors ${
              festive
                ? 'border-slate-300 dark:border-emerald-400/25 bg-slate-50 dark:bg-[#07221E] focus-within:border-emerald-600 dark:focus-within:border-amber-400'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 focus-within:border-blue-500'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.html,.css,audio/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleFilesSelected(e.target.files);
                }
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-2.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
              title="Adjuntar imagen, PDF, documento, código o audio"
              aria-label="Adjuntar archivo"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => void toggleVoiceRecording()}
              disabled={isTranscribing}
              className={`p-2.5 rounded-lg transition-colors shrink-0 cursor-pointer ${
                isRecording
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
              }`}
              title={isRecording ? 'Detener grabación de voz' : 'Hablar por micrófono'}
              aria-label={isRecording ? 'Detener micrófono' : 'Grabar voz'}
            >
              {isTranscribing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isRecording ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => void handlePaste(e)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                isRecording
                  ? 'Grabando audio... vuelve a pulsar el micrófono para transcribir'
                  : isTranscribing
                    ? 'Transcribiendo voz...'
                    : 'Escribe una pregunta, pega una captura (Ctrl+V) o adjunta un PDF...'
              }
              className="flex-1 max-h-40 min-h-[40px] py-2 px-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none resize-none"
            />

            <button
              type="button"
              disabled={isSending || (!input.trim() && attachments.length === 0)}
              onClick={() => void handleSend()}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-white text-xs font-medium disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer ${
                festive
                  ? 'bg-gradient-to-r from-emerald-700 to-amber-600 hover:brightness-110'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Enviar</span>
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 text-center">
            CHEPE AI protege tu privacidad y solicita autorización antes de guardar preferencias en
            memoria.
          </p>
        </div>
      </div>
    </div>
  );
};
