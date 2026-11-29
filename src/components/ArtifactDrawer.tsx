import React, { useState } from 'react';
import { Check, Code2, Copy, Download, Eye, X } from 'lucide-react';
import type { WorkspaceArtifact } from '../types';
import { downloadTextFile, rasterizeSvgToPng } from '../utils/files';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ArtifactDrawerProps {
  artifact: WorkspaceArtifact | null;
  onClose: () => void;
}

export const ArtifactDrawer: React.FC<ArtifactDrawerProps> = ({ artifact, onClose }) => {
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [copied, setCopied] = useState(false);

  if (!artifact) return null;

  const canPreview = artifact.kind === 'html' || artifact.kind === 'svg' || artifact.kind === 'document';
  const effectiveMode = canPreview ? viewMode : 'code';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    const extMap: Record<string, string> = {
      html: 'html',
      svg: 'svg',
      markdown: 'md',
      typescript: 'ts',
      javascript: 'js',
      python: 'py',
      json: 'json',
      css: 'css',
    };
    const ext = extMap[artifact.language.toLowerCase()] || (artifact.kind === 'document' ? 'md' : 'txt');
    const safeName = artifact.title
      .toLowerCase()
      .replace(/[^a-z0-9áéíóúñ_-]+/gi, '-')
      .replace(/^-|-$/g, '') || 'chepe-artefacto';
    downloadTextFile(`${safeName}.${ext}`, artifact.content);
  };

  const handleDownloadPng = async () => {
    if (artifact.kind !== 'svg') return;
    try {
      const safeName = artifact.title
        .toLowerCase()
        .replace(/[^a-z0-9áéíóúñ_-]+/gi, '-')
        .replace(/^-|-$/g, '') || 'chepe-ilustracion';
      await rasterizeSvgToPng(artifact.content, `${safeName}.png`);
    } catch {
      // fallback silently
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Vista previa de ${artifact.title}`}
    >
      <div className="flex flex-col w-full max-w-3xl h-full bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 shadow-xl">
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {artifact.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {artifact.kind.toUpperCase()} · {artifact.language}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canPreview && (
              <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    effectiveMode === 'preview'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Vista previa</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('code')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    effectiveMode === 'code'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Código</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copiado' : 'Copiar'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar</span>
            </button>

            {artifact.kind === 'svg' && (
              <button
                type="button"
                onClick={handleDownloadPng}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PNG</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Cerrar panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-50 dark:bg-[#0B1120]">
          {effectiveMode === 'preview' && artifact.kind === 'html' ? (
            <iframe
              title={artifact.title}
              srcDoc={artifact.content}
              sandbox="allow-scripts allow-forms"
              className="w-full h-full bg-white border-0"
            />
          ) : effectiveMode === 'preview' && artifact.kind === 'svg' ? (
            <div className="flex items-center justify-center min-h-full p-8">
              <div className="max-w-full max-h-full bg-white rounded-xl border border-slate-200 p-6 shadow-sm overflow-auto">
                <img
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(artifact.content)}`}
                  alt={artifact.title}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[65vh] object-contain"
                />
              </div>
            </div>
          ) : effectiveMode === 'preview' && artifact.kind === 'document' ? (
            <div className="max-w-2xl mx-auto p-6 sm:p-8 bg-white dark:bg-[#0F172A] min-h-full border-x border-slate-200/70 dark:border-slate-800">
              <MarkdownRenderer content={artifact.content} />
            </div>
          ) : (
            <pre className="p-5 text-xs leading-relaxed font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
              {artifact.content}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
