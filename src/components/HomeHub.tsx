import React, { useRef, useState } from 'react';
import {
  AudioLines,
  BookOpen,
  Calculator,
  Code2,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Send,
  Snowflake,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { AttachmentPayload, WorkspaceSection } from '../types';
import { blobToBase64, fileToAttachment, formatBytes } from '../utils/files';
import { RobotMascot } from './RobotMascot';

interface HomeHubProps {
  festive?: boolean;
  onNavigate: (section: WorkspaceSection, subTab?: string) => void;
  onQuickSend: (message: string, attachments: AttachmentPayload[]) => void;
  onOpenLiveVoice: () => void;
}

const FESTIVE_SUGGESTIONS = [
  'Organiza una cena navideña para 10 personas con menú y presupuesto',
  'Redacta un mensaje profesional de agradecimiento de fin de año',
  'Crea una tarjeta web navideña animada con HTML y CSS',
];

const CLASSIC_SUGGESTIONS = [
  'Resume un tema complejo en 5 puntos claros',
  'Ayúdame a planificar mi semana con prioridades',
  'Crea una página web moderna para un proyecto',
];

export const HomeHub: React.FC<HomeHubProps> = ({
  festive = false,
  onNavigate,
  onQuickSend,
  onOpenLiveVoice,
}) => {
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<AttachmentPayload[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const handleFiles = async (files: FileList | File[]) => {
    setError(null);
    const list = Array.from(files).slice(0, 4);
    const loaded: AttachmentPayload[] = [];
    for (const f of list) {
      try {
        loaded.push(await fileToAttachment(f));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo cargar el archivo.');
      }
    }
    if (loaded.length > 0) {
      setAttachments((prev) => [...prev, ...loaded].slice(0, 5));
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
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
      await handleFiles(files);
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!prompt.trim() && attachments.length === 0) return;
    onQuickSend(prompt.trim(), attachments);
    setPrompt('');
    setAttachments([]);
  };

  const toggleVoice = async () => {
    if (isRecording && recorderRef.current) {
      recorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 300) return;
        setIsTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const resp = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64, mimeType }),
          });
          const data = (await resp.json()) as { text?: string; error?: string };
          if (!resp.ok) throw new Error(data.error || 'Error de transcripción.');
          if (data.text) {
            setPrompt((prev) => (prev ? `${prev} ${data.text}` : data.text!));
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'No se pudo transcribir el audio.');
        } finally {
          setIsTranscribing(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setError('No se pudo acceder al micrófono. Revisa los permisos del navegador.');
    }
  };

  const quickCards: Array<{
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    tone: 'primary' | 'crimson' | 'gold';
    onClick: () => void;
  }> = [
    {
      title: 'Chat Inteligente',
      subtitle: 'Pregunta lo que quieras',
      icon: MessageSquare,
      tone: 'primary',
      onClick: () => onNavigate('chat'),
    },
    {
      title: 'Crear Imágenes',
      subtitle: 'Ilustraciones y SVG',
      icon: ImageIcon,
      tone: 'crimson',
      onClick: () => onNavigate('images'),
    },
    {
      title: 'Generador de Código',
      subtitle: 'Programa y crea proyectos',
      icon: Code2,
      tone: 'primary',
      onClick: () => onNavigate('tools', 'studio_code'),
    },
    {
      title: 'Calculadora',
      subtitle: 'Resuelve tus operaciones',
      icon: Calculator,
      tone: 'primary',
      onClick: () => onNavigate('tools', 'calculator'),
    },
    {
      title: 'Asistente Educativo',
      subtitle: 'Aprende y estudia',
      icon: BookOpen,
      tone: 'crimson',
      onClick: () =>
        onQuickSend(
          'Actúa como mi tutor educativo personal. Explícame paso a paso el tema que te voy a pedir y hazme preguntas de práctica al final.',
          []
        ),
    },
    {
      title: 'Más Herramientas',
      subtitle: 'Correo, archivos y más',
      icon: Star,
      tone: 'gold',
      onClick: () => onNavigate('tools', 'analyzer'),
    },
  ];

  const suggestions = festive ? FESTIVE_SUGGESTIONS : CLASSIC_SUGGESTIONS;

  return (
    <div
      className="h-full overflow-y-auto px-4 sm:px-8 py-5 sm:py-6 flex flex-col justify-between"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
      }}
    >
      <div className="max-w-5xl w-full mx-auto my-auto space-y-6 sm:space-y-8">
        {/* Hero Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-center">
          <div className="lg:col-span-5 flex justify-center">
            <RobotMascot size="lg" festive={festive} />
          </div>

          <div className="lg:col-span-7 flex flex-col items-center lg:items-start text-center lg:text-left">
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border text-xs sm:text-sm font-medium shadow-sm ${
                festive
                  ? 'border-amber-500/35 dark:border-amber-400/30 bg-white/95 dark:bg-[#07221E]/90 text-slate-800 dark:text-amber-100'
                  : 'border-slate-300/80 dark:border-blue-400/30 bg-white/90 dark:bg-[#0B1739]/85 text-slate-800 dark:text-slate-100'
              }`}
            >
              {festive ? (
                <Snowflake className="w-4 h-4 text-emerald-700 dark:text-amber-300 shrink-0" />
              ) : (
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
              )}
              <span>
                {festive
                  ? '¡Felices Fiestas! · ¿En qué puedo ayudarte hoy?'
                  : '¿En qué puedo ayudarte hoy?'}
              </span>
            </div>

            <h1 className="mt-4 font-display text-4xl sm:text-6xl font-bold tracking-tight text-slate-900 dark:text-white leading-none">
              Chepe{' '}
              <span
                className={`bg-clip-text text-transparent bg-gradient-to-r ${
                  festive
                    ? 'from-emerald-700 via-emerald-600 to-amber-600 dark:from-emerald-300 dark:via-amber-300 dark:to-amber-400'
                    : 'from-blue-600 to-cyan-500 dark:from-sky-400 dark:to-cyan-300'
                }`}
              >
                AI
              </span>
            </h1>

            <div
              className={`mt-3 h-[3px] w-64 max-w-full rounded-full bg-gradient-to-r from-transparent to-transparent ${
                festive ? 'via-amber-400 dark:via-amber-300/85' : 'via-cyan-400'
              }`}
            />

            <p className="mt-3 text-base sm:text-lg italic text-slate-600 dark:text-slate-200 max-w-md">
              Tu inteligencia artificial, siempre contigo
            </p>
          </div>
        </div>

        {/* 6 Feature Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {quickCards.map((card) => {
            const Icon = card.icon;
            const iconStyle = festive
              ? card.tone === 'gold'
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 group-hover:bg-amber-500 group-hover:text-slate-950'
                : card.tone === 'crimson'
                  ? 'bg-rose-600/12 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 group-hover:bg-rose-700 group-hover:text-white'
                  : 'bg-emerald-600/12 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 group-hover:bg-emerald-700 group-hover:text-white'
              : card.tone === 'gold'
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 group-hover:bg-amber-500 group-hover:text-white'
                : 'bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-sky-400 group-hover:bg-blue-600 group-hover:text-white';

            return (
              <button
                key={card.title}
                type="button"
                onClick={card.onClick}
                className={`group flex flex-col items-center text-center p-4 rounded-2xl border transition-all cursor-pointer shadow-sm hover:-translate-y-0.5 ${
                  festive
                    ? 'border-slate-200/90 dark:border-emerald-400/20 bg-white/95 dark:bg-[#061D1A]/85 hover:border-amber-500/60 dark:hover:border-amber-400/50'
                    : 'border-slate-200 dark:border-blue-400/25 bg-white/95 dark:bg-[#091536]/80 hover:border-blue-500 dark:hover:border-cyan-400/60'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 transition-colors ${iconStyle}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                  {card.title}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-300/80 leading-tight">
                  {card.subtitle}
                </div>
              </button>
            );
          })}
        </div>

        {/* Bottom Prompt Bar + Contextual Quick Prompts */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-center gap-2">
            {suggestions.map((text) => (
              <button
                key={text}
                type="button"
                onClick={() => onQuickSend(text, [])}
                className={`px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer text-left ${
                  festive
                    ? 'border-slate-200 dark:border-emerald-400/20 bg-white/80 dark:bg-[#07221E]/75 text-slate-700 dark:text-slate-200 hover:border-amber-500/60 dark:hover:border-amber-400/50'
                    : 'border-slate-200 dark:border-blue-400/20 bg-white/80 dark:bg-[#091536]/70 text-slate-700 dark:text-slate-300 hover:border-blue-400 dark:hover:border-cyan-400/50'
                }`}
              >
                {text}
              </button>
            ))}
          </div>

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                    festive
                      ? 'border-slate-200 dark:border-emerald-400/25 bg-white dark:bg-[#07221E]'
                      : 'border-slate-200 dark:border-blue-400/30 bg-white dark:bg-[#0B1739]'
                  }`}
                >
                  {att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 object-cover rounded"
                    />
                  ) : (
                    <FileText
                      className={`w-4 h-4 ${
                        festive ? 'text-emerald-600 dark:text-amber-300' : 'text-blue-500'
                      }`}
                    />
                  )}
                  <span className="truncate max-w-[140px] text-slate-800 dark:text-slate-100">
                    {att.name}
                  </span>
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {formatBytes(att.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                    }
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    aria-label={`Quitar ${att.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="px-4 py-2 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className={`flex items-center gap-2 rounded-2xl border px-3 py-2 shadow-lg transition-colors ${
              festive
                ? 'border-slate-300 dark:border-amber-400/30 bg-white dark:bg-[#061D1A]/95 shadow-emerald-950/15 focus-within:border-emerald-600 dark:focus-within:border-amber-400'
                : 'border-slate-300 dark:border-blue-400/35 bg-white dark:bg-[#081333]/90 shadow-blue-950/10 focus-within:border-blue-500 dark:focus-within:border-cyan-400'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.html,.css,audio/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div
              className={`pl-1.5 pr-1 shrink-0 ${
                festive
                  ? 'text-emerald-700 dark:text-amber-300'
                  : 'text-blue-600 dark:text-sky-400'
              }`}
            >
              <Sparkles className="w-5 h-5" />
            </div>

            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onPaste={(e) => void handlePaste(e)}
              placeholder={
                isRecording
                  ? 'Grabando voz... pulsa el micrófono para transcribir'
                  : isTranscribing
                    ? 'Transcribiendo voz...'
                    : 'Escribe tu pregunta o pega una captura (Ctrl+V)...'
              }
              className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none py-1.5 min-w-0"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-2 rounded-xl text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              title="Adjuntar archivo, imagen o PDF"
              aria-label="Adjuntar archivo"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => void toggleVoice()}
              disabled={isTranscribing}
              className={`p-2 rounded-xl transition-colors cursor-pointer shrink-0 ${
                isRecording
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
              title={isRecording ? 'Detener grabación' : 'Dictar por micrófono'}
              aria-label="Dictar por voz"
            >
              {isTranscribing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isRecording ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenLiveVoice}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors shrink-0 cursor-pointer ${
                festive
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20'
                  : 'border-cyan-500/40 bg-cyan-500/10 text-blue-700 dark:text-cyan-300 hover:bg-cyan-500/20'
              }`}
              title="Abrir conversación de voz en tiempo real"
              aria-label="Abrir chat de voz en vivo"
            >
              <AudioLines className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Voz</span>
            </button>

            <button
              type="submit"
              disabled={!prompt.trim() && attachments.length === 0}
              className={`w-10 h-10 rounded-xl text-white flex items-center justify-center hover:brightness-110 disabled:opacity-45 transition-all shrink-0 cursor-pointer ${
                festive
                  ? 'bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-600'
                  : 'bg-gradient-to-r from-blue-600 to-cyan-500'
              }`}
              aria-label="Enviar mensaje"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      {/* Bottom Attribution */}
      <div className="pt-4 text-center text-xs text-slate-500 dark:text-slate-400">
        <span className="font-medium text-slate-700 dark:text-slate-200">Chepe AI</span>
        <span className="mx-2" aria-hidden="true">
          ·
        </span>
        <span>
          {festive
            ? 'Edición Navideña · Proyecto independiente de Guatemala'
            : 'Proyecto independiente de Guatemala'}
        </span>
      </div>
    </div>
  );
};
