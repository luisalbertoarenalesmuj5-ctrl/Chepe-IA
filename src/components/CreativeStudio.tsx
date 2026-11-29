import React, { useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileText,
  Film,
  Info,
  Layout,
  Loader2,
  PenTool,
  Sparkles,
} from 'lucide-react';
import type { StudioKind, WorkspaceArtifact } from '../types';
import { downloadTextFile, rasterizeSvgToPng } from '../utils/files';
import { MarkdownRenderer } from './MarkdownRenderer';

const STUDIO_TABS: Array<{
  id: StudioKind;
  label: string;
  description: string;
  placeholder: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'web',
    label: 'Página Web / App',
    description: 'Genera páginas web y aplicaciones HTML/CSS/JS completas con vista previa en vivo.',
    placeholder:
      'Ejemplo: Crea un gestor de presupuesto personal mensual con gráfica de barras en canvas, categorías editables y balance en tiempo real.',
    icon: Layout,
  },
  {
    id: 'code',
    label: 'Código',
    description: 'Genera módulos, APIs, componentes o scripts listos para producción.',
    placeholder:
      'Ejemplo: Escribe un servicio en TypeScript para validar CSV con detección de columnas faltantes y reporte de errores.',
    icon: Code2,
  },
  {
    id: 'vector',
    label: 'Ilustración SVG',
    description: 'Diseña gráficos vectoriales escalables, diagramas e iconos exportables a SVG y PNG.',
    placeholder:
      'Ejemplo: Diagrama limpio de arquitectura cliente-servidor con balanceador de carga, API REST y base de datos.',
    icon: PenTool,
  },
  {
    id: 'video_script',
    label: 'Guion de Video',
    description: 'Estructura guiones escena por escena con tiempos, locución, encuadre y notas visuales.',
    placeholder:
      'Ejemplo: Video explicativo de 60 segundos sobre energía solar residencial para redes sociales.',
    icon: Film,
  },
  {
    id: 'document',
    label: 'Documento',
    description: 'Redacta propuestas, informes ejecutivos, manuales técnicos o planes de proyecto.',
    placeholder:
      'Ejemplo: Propuesta comercial de servicios de automatización para una clínica dental mediana.',
    icon: FileText,
  },
  {
    id: 'story',
    label: 'Historia',
    description: 'Escribe relatos, cuentos o narrativas creativas con arco dramático cuidado.',
    placeholder:
      'Ejemplo: Relato corto de ciencia ficción optimista sobre una estación meteorológica en los Andes en 2045.',
    icon: Sparkles,
  },
];

interface CreativeStudioProps {
  initialKind?: StudioKind;
}

export const CreativeStudio: React.FC<CreativeStudioProps> = ({ initialKind = 'web' }) => {
  const [kind, setKind] = useState<StudioKind>(initialKind);
  const [prompt, setPrompt] = useState('');

  React.useEffect(() => {
    setKind(initialKind);
  }, [initialKind]);
  const [language, setLanguage] = useState('TypeScript');
  const [extraContext, setExtraContext] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [artifact, setArtifact] = useState<WorkspaceArtifact | null>(null);
  const [summary, setSummary] = useState<string>('');
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [copied, setCopied] = useState(false);

  const activeTab = STUDIO_TABS.find((t) => t.id === kind) ?? STUDIO_TABS[0];

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;
    setError(null);
    setIsGenerating(true);

    try {
      const resp = await fetch('/api/studio/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          prompt,
          language: kind === 'code' ? language : undefined,
          extraContext,
        }),
      });
      const data = (await resp.json()) as {
        artifact?: WorkspaceArtifact;
        summary?: string;
        error?: string;
      };
      if (!resp.ok || !data.artifact) {
        throw new Error(data.error || 'No se pudo generar el proyecto.');
      }
      setArtifact(data.artifact);
      setSummary(data.summary || '');
      setViewMode(kind === 'code' ? 'code' : 'preview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error en Estudio Creativo.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!artifact) return;
    try {
      await navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    if (!artifact) return;
    const extMap: Record<string, string> = {
      html: 'html',
      svg: 'svg',
      markdown: 'md',
      typescript: 'ts',
      python: 'py',
      javascript: 'js',
    };
    const ext = extMap[artifact.language.toLowerCase()] || 'txt';
    const baseName = artifact.title
      .toLowerCase()
      .replace(/[^a-z0-9áéíóúñ_-]+/gi, '-')
      .replace(/^-|-$/g, '') || 'creacion';
    downloadTextFile(`${baseName}.${ext}`, artifact.content);
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Estudio Creativo
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Crea páginas web funcionales, código, ilustraciones vectoriales SVG, guiones de video,
            documentos e historias con vista previa y exportación directa.
          </p>
        </div>

        {/* Mode Tabs */}
        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 w-fit">
          {STUDIO_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = tab.id === kind;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setKind(tab.id);
                  setError(null);
                }}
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

        {kind === 'vector' && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-xs text-slate-600 dark:text-slate-300">
            <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-slate-900 dark:text-slate-100">
                Nota de transparencia sobre imágenes:
              </strong>{' '}
              Los modelos dedicados de generación de fotografía/raster (como{' '}
              <code>gemini-3.1-flash-lite-image</code>) requieren una clave de API de pago en AI
              Studio. En este modo creamos ilustraciones y diagramas vectoriales <strong>SVG reales</strong>{' '}
              con exportación directa a <code>.svg</code> y <code>.png</code>.
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Prompt Form */}
          <form
            onSubmit={handleGenerate}
            className="lg:col-span-5 space-y-4 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]"
          >
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {activeTab.label}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {activeTab.description}
              </p>
            </div>

            {kind === 'code' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Lenguaje o entorno
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="TypeScript">TypeScript</option>
                  <option value="Python">Python</option>
                  <option value="JavaScript">JavaScript</option>
                  <option value="React + Tailwind">React + Tailwind</option>
                  <option value="SQL">SQL</option>
                  <option value="Go">Go</option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Descripción detallada
              </label>
              <textarea
                rows={5}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={activeTab.placeholder}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Requisitos o estilo adicional (opcional)
              </label>
              <input
                type="text"
                value={extraContext}
                onChange={(e) => setExtraContext(e.target.value)}
                placeholder="Tono formal, paleta sobria, compatibilidad móvil..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>

            {error && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isGenerating || !prompt.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generando creación...</span>
                </>
              ) : (
                <span>Generar ahora</span>
              )}
            </button>
          </form>

          {/* Output Canvas */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden min-h-[460px] flex flex-col">
            {!artifact ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Lienzo de vista previa y código
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                  Describe tu idea en el panel izquierdo. Aquí podrás probar páginas web en vivo,
                  visualizar ilustraciones SVG, leer documentos y descargar los archivos.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {artifact.title}
                    </div>
                    {summary && (
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-md">
                        {summary}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {artifact.kind !== 'code' && (
                      <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                        <button
                          type="button"
                          onClick={() => setViewMode('preview')}
                          className={`flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                            viewMode === 'preview'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Vista</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewMode('code')}
                          className={`flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                            viewMode === 'code'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <Code2 className="w-3.5 h-3.5" />
                          <span>Fuente</span>
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'Copiado' : 'Copiar'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownload}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Descargar</span>
                    </button>

                    {artifact.kind === 'svg' && (
                      <button
                        type="button"
                        onClick={() => void rasterizeSvgToPng(artifact.content, 'ilustracion.png')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PNG</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 overflow-auto min-h-[400px] bg-slate-50 dark:bg-[#0B1120]">
                  {viewMode === 'preview' && artifact.kind === 'html' ? (
                    <iframe
                      title={artifact.title}
                      srcDoc={artifact.content}
                      sandbox="allow-scripts allow-forms"
                      className="w-full h-[520px] bg-white border-0"
                    />
                  ) : viewMode === 'preview' && artifact.kind === 'svg' ? (
                    <div className="flex items-center justify-center p-6 min-h-[400px]">
                      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
                        <img
                          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(artifact.content)}`}
                          alt={artifact.title}
                          referrerPolicy="no-referrer"
                          className="max-w-full max-h-[420px] object-contain"
                        />
                      </div>
                    </div>
                  ) : viewMode === 'preview' && artifact.kind === 'document' ? (
                    <div className="p-6 bg-white dark:bg-[#0F172A] min-h-[400px]">
                      <MarkdownRenderer content={artifact.content} />
                    </div>
                  ) : (
                    <pre className="p-5 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
                      {artifact.content}
                    </pre>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
