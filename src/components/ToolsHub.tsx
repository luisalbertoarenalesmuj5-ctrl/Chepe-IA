import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Calculator,
  Code2,
  Download,
  FileSearch,
  FileText,
  Loader2,
  Mail,
  Mic,
  MicOff,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type { AttachmentPayload, CalculatorHistoryEntry } from '../types';
import { blobToBase64, fileToAttachment, formatBytes } from '../utils/files';
import { CreativeStudio } from './CreativeStudio';
import { GmailPanel } from './GmailPanel';
import { MarkdownRenderer } from './MarkdownRenderer';

export type ToolTab = 'calculator' | 'analyzer' | 'voice' | 'studio_code' | 'gmail';

interface ToolsHubProps {
  initialTab?: ToolTab;
  user?: User | null;
  accessToken?: string | null;
  isSigningIn?: boolean;
  onSignIn?: () => Promise<void>;
}

const CALC_PRESETS = [
  { label: 'Interés compuesto', expr: '15000 * (1 + 0.085)^5' },
  { label: 'Conversión km → millas', expr: '125 km to miles' },
  { label: 'Derivada simbólica', expr: "derivative('x^3 + 4*x^2 - 7*x', 'x')" },
  { label: 'Determinante 2x2', expr: 'det([[4, 2], [1, 3]])' },
  { label: 'Trigonometría', expr: 'sin(45 deg)^2 + cos(45 deg)^2' },
];

const KEYPAD_BUTTONS = [
  '7', '8', '9', '/', '(',
  '4', '5', '6', '*', ')',
  '1', '2', '3', '-', '^',
  '0', '.', '%', '+', 'sqrt(',
];

export const ToolsHub: React.FC<ToolsHubProps> = ({
  initialTab = 'calculator',
  user = null,
  accessToken = null,
  isSigningIn = false,
  onSignIn = async () => {},
}) => {
  const [activeTab, setActiveTab] = useState<ToolTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Calculator state
  const [expression, setExpression] = useState('');
  const [calcResult, setCalcResult] = useState<string | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);
  const [calcHistory, setCalcHistory] = useState<CalculatorHistoryEntry[]>([]);

  // Analyzer state
  const [attachment, setAttachment] = useState<AttachmentPayload | null>(null);
  const [analyzeMode, setAnalyzeMode] = useState('general');
  const [analyzeQuestion, setAnalyzeQuestion] = useState('');
  const [analysisText, setAnalysisText] = useState('');
  const [analysisModel, setAnalysisModel] = useState('');
  const [analyzeLoading, setAnalyzeLoading] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Voice Studio state
  const [ttsText, setTtsText] = useState('');
  const [ttsVoice, setTtsVoice] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [ttsStyle, setTtsStyle] = useState('Voz natural, cálida, clara y profesional en español');
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [ttsLoading, setTtsLoading] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);

  const [sttRecording, setSttRecording] = useState(false);
  const [sttLoading, setSttLoading] = useState(false);
  const [sttTranscript, setSttTranscript] = useState('');
  const [sttError, setSttError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        const resp = await fetch('/api/calculator/history');
        if (resp.ok) {
          const data = (await resp.json()) as { history?: CalculatorHistoryEntry[] };
          if (data.history) setCalcHistory(data.history);
        }
      } catch {
        // ignore
      }
    })();
  }, []);

  const evaluateExpression = async (exprToRun?: string) => {
    const target = (exprToRun ?? expression).trim();
    if (!target) return;
    setCalcError(null);
    setCalcLoading(true);
    try {
      const resp = await fetch('/api/calculator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expression: target }),
      });
      const data = (await resp.json()) as { entry?: CalculatorHistoryEntry; error?: string };
      if (!resp.ok || !data.entry) {
        throw new Error(data.error || 'No se pudo evaluar la expresión.');
      }
      setCalcResult(data.entry.result);
      setCalcHistory((prev) => [data.entry!, ...prev].slice(0, 50));
    } catch (err) {
      setCalcError(err instanceof Error ? err.message : 'Error de cálculo.');
      setCalcResult(null);
    } finally {
      setCalcLoading(false);
    }
  };

  const clearCalcHistory = async () => {
    await fetch('/api/calculator/history', { method: 'DELETE' });
    setCalcHistory([]);
  };

  const handleFilePick = async (file: File) => {
    setAnalyzeError(null);
    try {
      const att = await fileToAttachment(file);
      setAttachment(att);
      setAnalysisText('');
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'No se pudo cargar el archivo.');
    }
  };

  const handleRunAnalysis = async () => {
    if (!attachment || analyzeLoading) return;
    setAnalyzeError(null);
    setAnalyzeLoading(true);
    try {
      const resp = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attachment,
          mode: analyzeMode,
          question: analyzeQuestion,
        }),
      });
      const data = (await resp.json()) as {
        analysis?: string;
        modelUsed?: string;
        error?: string;
      };
      if (!resp.ok || !data.analysis) {
        throw new Error(data.error || 'No se pudo analizar el archivo.');
      }
      setAnalysisText(data.analysis);
      setAnalysisModel(data.modelUsed || '');
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Error al analizar.');
    } finally {
      setAnalyzeLoading(false);
    }
  };

  const handleGenerateTts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ttsText.trim() || ttsLoading) return;
    setTtsError(null);
    setTtsLoading(true);
    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: ttsText,
          voiceName: ttsVoice,
          style: ttsStyle,
        }),
      });
      const data = (await resp.json()) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };
      if (!resp.ok || !data.audioBase64) {
        throw new Error(data.error || 'No se pudo generar la voz.');
      }
      setTtsAudioUrl(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : 'Error al sintetizar voz.');
    } finally {
      setTtsLoading(false);
    }
  };

  const toggleSttMic = async () => {
    if (sttRecording && recorderRef.current) {
      recorderRef.current.stop();
      setSttRecording(false);
      return;
    }
    setSttError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const rec = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 300) return;
        setSttLoading(true);
        try {
          const base64 = await blobToBase64(blob);
          const resp = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64: base64, mimeType }),
          });
          const data = (await resp.json()) as { text?: string; error?: string };
          if (!resp.ok) throw new Error(data.error || 'Error de transcripción.');
          setSttTranscript(data.text || '');
        } catch (err) {
          setSttError(err instanceof Error ? err.message : 'Error al transcribir.');
        } finally {
          setSttLoading(false);
        }
      };
      recorderRef.current = rec;
      rec.start();
      setSttRecording(true);
    } catch {
      setSttError('No se pudo acceder al micrófono.');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Centro de Herramientas
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Herramientas reales conectadas a motores dedicados: cálculo científico con mathjs,
            análisis multimodal de documentos y estudio de voz bidireccional.
          </p>
        </div>

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 w-fit">
          {[
            { id: 'calculator', label: 'Calculadora científica', icon: Calculator },
            { id: 'studio_code', label: 'Generador de código y web', icon: Code2 },
            { id: 'analyzer', label: 'Analizador de archivos', icon: FileSearch },
            { id: 'voice', label: 'Texto a voz y dictado', icon: Volume2 },
            { id: 'gmail', label: 'Correo Gmail', icon: Mail },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as ToolTab)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Calculator */}
        {activeTab === 'calculator' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Expresión matemática, algebraica o conversión de unidades
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={expression}
                    onChange={(e) => setExpression(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void evaluateExpression();
                    }}
                    placeholder="Ej. (1250 * 1.16) + sqrt(144) o 40 degC to degF"
                    className="flex-1 px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={calcLoading || !expression.trim()}
                    onClick={() => void evaluateExpression()}
                    className="px-4 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {calcLoading ? 'Calculando...' : 'Calcular'}
                  </button>
                </div>
              </div>

              {(calcResult !== null || calcError) && (
                <div
                  className={`p-4 rounded-lg border ${
                    calcError
                      ? 'border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900'
                  }`}
                >
                  {calcError ? (
                    <div className="text-xs">{calcError}</div>
                  ) : (
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Resultado</div>
                      <div className="mt-1 text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums break-all">
                        {calcResult}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Keypad */}
              <div className="grid grid-cols-5 gap-2">
                {KEYPAD_BUTTONS.map((btn) => (
                  <button
                    key={btn}
                    type="button"
                    onClick={() => setExpression((prev) => `${prev}${btn}`)}
                    className="py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm font-mono text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {btn}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setExpression('');
                    setCalcResult(null);
                    setCalcError(null);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Limpiar
                </button>
                <div className="flex flex-wrap gap-1.5">
                  {CALC_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setExpression(p.expr);
                        void evaluateExpression(p.expr);
                      }}
                      className="px-2.5 py-1 text-xs rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* History */}
            <div className="lg:col-span-5 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Historial de cálculos
                </h3>
                {calcHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void clearCalcHistory()}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Borrar</span>
                  </button>
                )}
              </div>

              {calcHistory.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  Tus operaciones verificadas aparecerán aquí.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                  {calcHistory.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setExpression(item.expression);
                        setCalcResult(item.result);
                      }}
                      className="w-full text-left py-2.5 hover:bg-slate-50 dark:hover:bg-slate-900/60 px-2 rounded transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                        {item.expression}
                      </div>
                      <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        = {item.result}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Multimodal File Analyzer */}
        {activeTab === 'analyzer' && (
          <div
            className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            onPaste={(e) => {
              const items = e.clipboardData?.items;
              if (!items) return;
              for (const item of Array.from(items)) {
                if (item.kind === 'file') {
                  const file = item.getAsFile();
                  if (file) {
                    e.preventDefault();
                    void handleFilePick(file);
                    break;
                  }
                }
              }
            }}
          >
            <div className="lg:col-span-5 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.html,.css,audio/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFilePick(f);
                  e.target.value = '';
                }}
              />

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFilePick(f);
                }}
                onClick={() => fileInputRef.current?.click()}
                className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center hover:border-blue-500 transition-colors cursor-pointer bg-slate-50 dark:bg-slate-900/50"
              >
                <Upload className="w-6 h-6 mx-auto text-slate-500 mb-2" />
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Sube, arrastra o pega una captura (Ctrl+V)
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Soporta imágenes, fotografías, capturas, PDF, código, CSV, texto y audio hasta 15 MB.
                </p>
              </div>

              {attachment && (
                <div className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                  {attachment.previewUrl ? (
                    <img
                      src={attachment.previewUrl}
                      alt={attachment.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 object-cover rounded"
                    />
                  ) : (
                    <FileText className="w-6 h-6 text-blue-600 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {attachment.name}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {attachment.mimeType} · {formatBytes(attachment.size)}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Tipo de análisis
                </label>
                <select
                  value={analyzeMode}
                  onChange={(e) => setAnalyzeMode(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="general">Resumen completo y hallazgos</option>
                  <option value="ocr">Extraer texto completo (OCR)</option>
                  <option value="data">Extraer tablas, cifras y entidades</option>
                  <option value="code">Explicar código o documento técnico</option>
                  <option value="custom">Responder pregunta específica</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Instrucción o pregunta adicional (opcional)
                </label>
                <textarea
                  rows={3}
                  value={analyzeQuestion}
                  onChange={(e) => setAnalyzeQuestion(e.target.value)}
                  placeholder="Ej. ¿Cuál es el total de la factura y qué cláusulas requieren revisión?"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              {analyzeError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                  {analyzeError}
                </div>
              )}

              <button
                type="button"
                disabled={!attachment || analyzeLoading}
                onClick={() => void handleRunAnalysis()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {analyzeLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Analizando archivo...</span>
                  </>
                ) : (
                  <span>Analizar archivo</span>
                )}
              </button>
            </div>

            <div className="lg:col-span-7 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] min-h-[380px]">
              {!analysisText ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-16">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Resultado del análisis multimodal
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                    Sube cualquier PDF, fotografía, captura de pantalla, código o archivo de audio
                    para obtener un informe estructurado en español.
                  </p>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <span>Informe generado por CHEPE AI</span>
                    {analysisModel && <span>Modelo: {analysisModel}</span>}
                  </div>
                  <MarkdownRenderer content={analysisText} />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Voice Studio (TTS & STT) */}
        {activeTab === 'voice' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* TTS */}
            <form
              onSubmit={handleGenerateTts}
              className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4"
            >
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Convertir texto a voz (WAV)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Genera audio natural en formato WAV descargable con voces neuronales reales.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Voz
                  </label>
                  <select
                    value={ttsVoice}
                    onChange={(e) =>
                      setTtsVoice(
                        e.target.value as 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'
                      )
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Kore">Kore</option>
                    <option value="Zephyr">Zephyr</option>
                    <option value="Puck">Puck</option>
                    <option value="Charon">Charon</option>
                    <option value="Fenrir">Fenrir</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Estilo de locución
                  </label>
                  <input
                    type="text"
                    value={ttsStyle}
                    onChange={(e) => setTtsStyle(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Texto a narrar
                </label>
                <textarea
                  rows={5}
                  value={ttsText}
                  onChange={(e) => setTtsText(e.target.value)}
                  placeholder="Escribe aquí el texto que deseas escuchar..."
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              {ttsError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                  {ttsError}
                </div>
              )}

              <button
                type="submit"
                disabled={ttsLoading || !ttsText.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {ttsLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generando audio...</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4" />
                    <span>Generar audio</span>
                  </>
                )}
              </button>

              {ttsAudioUrl && (
                <div className="pt-2 space-y-2">
                  <audio controls src={ttsAudioUrl} className="w-full" />
                  <a
                    href={ttsAudioUrl}
                    download="chepe-ai-voz.wav"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descargar archivo WAV</span>
                  </a>
                </div>
              )}
            </form>

            {/* STT */}
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Dictado y transcripción de voz
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Graba desde tu micrófono para convertir voz en texto con alta precisión.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void toggleSttMic()}
                disabled={sttLoading}
                className={`w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  sttRecording
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {sttLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Transcribiendo audio...</span>
                  </>
                ) : sttRecording ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    <span>Detener grabación y transcribir</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span>Iniciar grabación por micrófono</span>
                  </>
                )}
              </button>

              {sttError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                  {sttError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Transcripción obtenida
                </label>
                <textarea
                  rows={6}
                  value={sttTranscript}
                  onChange={(e) => setSttTranscript(e.target.value)}
                  placeholder="Aquí aparecerá el texto transcrito de tu grabación..."
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Code & Web Studio */}
        {activeTab === 'studio_code' && (
          <div className="-mx-4 sm:-mx-6 -mt-2">
            <CreativeStudio initialKind="code" />
          </div>
        )}

        {/* Tab 5: Gmail Account Integration */}
        {activeTab === 'gmail' && (
          <GmailPanel
            user={user}
            accessToken={accessToken}
            isSigningIn={isSigningIn}
            onSignIn={onSignIn}
          />
        )}
      </div>
    </div>
  );
};
