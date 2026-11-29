import React, { useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  Globe,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { ChepeApiConfig, ChepeModelDefinition, ThinkingDepth } from '../types';

interface ModelApiHubProps {
  models: ChepeModelDefinition[];
  config: ChepeApiConfig;
  hasExternalApiKey: boolean;
  festive?: boolean;
  onRefresh: () => Promise<void>;
  onSelectForChat: (modelId: string) => void;
}

export const ModelApiHub: React.FC<ModelApiHubProps> = ({
  models,
  config,
  hasExternalApiKey,
  festive = false,
  onRefresh,
  onSelectForChat,
}) => {
  const [name, setName] = useState('');
  const [tagline, setTagline] = useState('');
  const [description, setDescription] = useState('');
  const [reasoningDepth, setReasoningDepth] = useState<ThinkingDepth>('high');
  const [defaultWebSearch, setDefaultWebSearch] = useState(false);
  const [systemPromptAddon, setSystemPromptAddon] = useState('');
  const [savingModel, setSavingModel] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [testModel, setTestModel] = useState(config.defaultModelId || 'chepe-1');
  const [testPrompt, setTestPrompt] = useState(
    'Preséntate brevemente como el modelo propio de Chepe AI e indica tus capacidades principales.'
  );
  const [testLoading, setTestLoading] = useState(false);
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<'curl' | 'js' | 'endpoint' | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const completionEndpoint = `${origin}/api/v1/chat/completions`;

  const handleSetDefaultModel = async (modelId: string) => {
    setSavingConfig(true);
    try {
      const resp = await fetch('/api/v1/models/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultModelId: modelId }),
      });
      if (resp.ok) {
        setTestModel(modelId);
        await onRefresh();
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleApiEnabled = async () => {
    setSavingConfig(true);
    try {
      const resp = await fetch('/api/v1/models/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiEnabled: !config.apiEnabled }),
      });
      if (resp.ok) {
        await onRefresh();
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCreateCustomModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || savingModel) return;
    setFormError(null);
    setSavingModel(true);
    try {
      const resp = await fetch('/api/v1/models/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          tagline: tagline.trim() || undefined,
          description: description.trim() || undefined,
          reasoningDepth,
          defaultWebSearch,
          systemPromptAddon: systemPromptAddon.trim(),
        }),
      });
      const data = (await resp.json()) as { model?: ChepeModelDefinition; error?: string };
      if (!resp.ok || !data.model) {
        throw new Error(data.error || 'No se pudo crear el modelo.');
      }
      setName('');
      setTagline('');
      setDescription('');
      setSystemPromptAddon('');
      setDefaultWebSearch(false);
      setReasoningDepth('high');
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al crear modelo personalizado.');
    } finally {
      setSavingModel(false);
    }
  };

  const handleDeleteCustomModel = async (id: string) => {
    const resp = await fetch(`/api/v1/models/custom/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (resp.ok) {
      await onRefresh();
    }
  };

  const handleRunPlayground = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPrompt.trim() || testLoading) return;
    setTestError(null);
    setTestOutput(null);
    setTestLoading(true);
    try {
      const resp = await fetch('/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Chepe-Playground': '1',
        },
        body: JSON.stringify({
          model: testModel,
          messages: [{ role: 'user', content: testPrompt.trim() }],
          language: 'es',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error?.message || data?.error || 'Error al probar el endpoint.');
      }
      setTestOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Error en la prueba del API.');
    } finally {
      setTestLoading(false);
    }
  };

  const curlSnippet = `curl -X POST "${completionEndpoint}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer TU_CHEPE_API_KEY" \\
  -d '{
    "model": "${testModel}",
    "messages": [
      { "role": "user", "content": "Hola Chepe AI, ¿qué puedes hacer?" }
    ],
    "language": "es"
  }'`;

  const jsSnippet = `const resp = await fetch("${completionEndpoint}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": "Bearer TU_CHEPE_API_KEY"
  },
  body: JSON.stringify({
    model: "${testModel}",
    messages: [{ role: "user", content: "Hola Chepe AI" }],
    language: "es"
  })
});
const data = await resp.json();
console.log(data.choices[0].message.content);`;

  const copyText = async (key: 'curl' | 'js' | 'endpoint', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedCode(key);
      setTimeout(() => setCopiedCode(null), 1600);
    } catch {
      // ignore
    }
  };

  const surfaceClass = festive
    ? 'border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#061D1A]/90'
    : 'border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536]/85';

  const inputClass = festive
    ? 'border-slate-200 dark:border-emerald-400/25 bg-slate-50 dark:bg-[#041513] text-slate-900 dark:text-slate-100 focus:border-emerald-600 dark:focus:border-amber-400'
    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-blue-500';

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-slate-900 dark:text-white">
              Modelos Propios y API de Chepe AI
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Administra la familia de modelos propios de Chepe AI, crea variantes personalizadas y
              conecta aplicaciones externas mediante tu propia API REST.
            </p>
          </div>

          <button
            type="button"
            disabled={savingConfig}
            onClick={() => void handleToggleApiEnabled()}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              config.apiEnabled
                ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span>API REST {config.apiEnabled ? 'Activa' : 'Pausada'}</span>
          </button>
        </div>

        {/* Model Family Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Cpu
                className={`w-4 h-4 ${
                  festive ? 'text-emerald-600 dark:text-amber-300' : 'text-blue-600 dark:text-sky-400'
                }`}
              />
              <span>Catálogo de Modelos Chepe AI ({models.length})</span>
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {models.map((m) => {
              const isDefault = config.defaultModelId === m.id;
              return (
                <div
                  key={m.id}
                  className={`p-5 rounded-2xl border transition-colors flex flex-col justify-between gap-4 ${
                    isDefault
                      ? festive
                        ? 'border-amber-500/60 dark:border-amber-400/55 bg-white dark:bg-[#07231E]'
                        : 'border-blue-500/60 dark:border-cyan-400/55 bg-white dark:bg-[#0B1942]'
                      : surfaceClass
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-semibold text-slate-900 dark:text-white">
                            {m.name}
                          </span>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {m.id}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs font-medium text-emerald-700 dark:text-amber-300">
                          {m.tagline}
                        </div>
                      </div>

                      {m.isCustom && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteCustomModel(m.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          aria-label={`Eliminar ${m.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <p className="mt-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {m.description}
                    </p>

                    <div className="mt-3 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>
                        Razonamiento:{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {m.reasoningDepth === 'xhigh'
                            ? 'Profundo'
                            : m.reasoningDepth === 'low'
                              ? 'Rápido'
                              : 'Equilibrado'}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{m.capabilities.join(' · ')}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-white/10">
                    <button
                      type="button"
                      disabled={isDefault || savingConfig}
                      onClick={() => void handleSetDefaultModel(m.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        isDefault
                          ? festive
                            ? 'bg-emerald-700 text-white cursor-default'
                            : 'bg-blue-600 text-white cursor-default'
                          : 'border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10'
                      }`}
                    >
                      {isDefault ? 'Predeterminado' : 'Usar por defecto'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectForChat(m.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        festive
                          ? 'border-amber-500/40 text-amber-800 dark:text-amber-300 hover:bg-amber-500/15'
                          : 'border-cyan-500/40 text-blue-700 dark:text-cyan-300 hover:bg-cyan-500/15'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Abrir en Chat</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Create Custom Model + API Endpoints */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Custom Model Builder */}
          <form
            onSubmit={handleCreateCustomModel}
            className={`lg:col-span-5 p-5 rounded-2xl border space-y-4 ${surfaceClass}`}
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-emerald-600 dark:text-amber-300" />
                <span>Crear modelo propio de Chepe AI</span>
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Define un modelo especializado con su propio ID, nivel de razonamiento e
                instrucciones base reutilizable tanto en el chat como en la API.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nombre del modelo
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Chepe-1 Programador"
                className={`w-full px-3 py-2 text-sm rounded-lg border focus:outline-none ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subtítulo corto
              </label>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="Ej. Especialista en TypeScript, Python y APIs"
                className={`w-full px-3 py-2 text-sm rounded-lg border focus:outline-none ${inputClass}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Razonamiento
                </label>
                <select
                  value={reasoningDepth}
                  onChange={(e) => setReasoningDepth(e.target.value as ThinkingDepth)}
                  className={`w-full px-3 py-2 text-sm rounded-lg border focus:outline-none ${inputClass}`}
                >
                  <option value="low">Rápido</option>
                  <option value="high">Equilibrado</option>
                  <option value="xhigh">Profundo</option>
                </select>
              </div>

              <div className="flex items-end pb-1.5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={defaultWebSearch}
                    onChange={(e) => setDefaultWebSearch(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <Globe className="w-3.5 h-3.5" />
                  <span>Web activa</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Descripción
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe para qué tareas está optimizado este modelo"
                className={`w-full px-3 py-2 text-sm rounded-lg border focus:outline-none ${inputClass}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Instrucciones del sistema del modelo
              </label>
              <textarea
                rows={4}
                value={systemPromptAddon}
                onChange={(e) => setSystemPromptAddon(e.target.value)}
                placeholder="Ej. Responde siempre con código limpio, tipado estricto y pasos breves de verificación."
                className={`w-full px-3 py-2 text-sm rounded-lg border focus:outline-none ${inputClass}`}
              />
            </div>

            {formError && (
              <div className="p-2.5 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={!name.trim() || savingModel}
              className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-50 transition-colors cursor-pointer ${
                festive
                  ? 'bg-gradient-to-r from-emerald-700 to-amber-600 hover:brightness-110'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {savingModel ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Guardando modelo...</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>Guardar modelo propio</span>
                </>
              )}
            </button>
          </form>

          {/* REST API Documentation & Live Playground */}
          <div className={`lg:col-span-7 p-5 rounded-2xl border space-y-5 ${surfaceClass}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-600 dark:text-amber-300" />
                  <span>API REST Propia de Chepe AI</span>
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Compatible con el formato estándar de chat completions para conectar tus apps,
                  bots o scripts directamente a tus modelos de Chepe AI.
                </p>
              </div>
            </div>

            {/* Security Notice */}
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-black/25 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-amber-300 shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-900 dark:text-white">
                  Autenticación externa ({hasExternalApiKey ? 'CHEPE_API_KEY configurada' : 'Pendiente en Secrets'}):
                </strong>{' '}
                Las credenciales de acceso se mantienen exclusivamente en el servidor mediante la
                variable <code className="font-mono">CHEPE_API_KEY</code> en{' '}
                <strong>Settings &gt; Secrets</strong>. En llamadas externas envía{' '}
                <code className="font-mono">Authorization: Bearer TU_CHEPE_API_KEY</code>.
              </div>
            </div>

            {/* Endpoint URL */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Endpoint principal (POST)
              </div>
              <div className="flex items-center gap-2">
                <code
                  className={`flex-1 px-3 py-2 rounded-lg border text-xs font-mono truncate ${inputClass}`}
                >
                  {completionEndpoint}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText('endpoint', completionEndpoint)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer shrink-0 inline-flex items-center gap-1"
                >
                  {copiedCode === 'endpoint' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedCode === 'endpoint' ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                GET {origin}/api/v1/models · POST {origin}/api/v1/chat/completions
              </div>
            </div>

            {/* Code Snippets */}
            <div className="grid grid-cols-1 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Ejemplo cURL
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('curl', curlSnippet)}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    {copiedCode === 'curl' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCode === 'curl' ? 'Copiado' : 'Copiar cURL'}</span>
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto border border-white/10">
                  {curlSnippet}
                </pre>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Ejemplo JavaScript / TypeScript
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('js', jsSnippet)}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    {copiedCode === 'js' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCode === 'js' ? 'Copiado' : 'Copiar JS'}</span>
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto border border-white/10">
                  {jsSnippet}
                </pre>
              </div>
            </div>

            {/* Live Interactive Tester */}
            <form
              onSubmit={handleRunPlayground}
              className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Probar API de Chepe AI en vivo
                </span>
                <select
                  value={testModel}
                  onChange={(e) => setTestModel(e.target.value)}
                  aria-label="Modelo a probar"
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border focus:outline-none ${inputClass}`}
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.id})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={testPrompt}
                  onChange={(e) => setTestPrompt(e.target.value)}
                  placeholder="Escribe un prompt de prueba para /api/v1/chat/completions..."
                  className={`flex-1 px-3 py-2 text-sm rounded-lg border focus:outline-none ${inputClass}`}
                />
                <button
                  type="submit"
                  disabled={testLoading || !testPrompt.trim() || !config.apiEnabled}
                  className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap ${
                    festive
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {testLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Ejecutando...</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>Probar endpoint</span>
                    </>
                  )}
                </button>
              </div>

              {testError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                  {testError}
                </div>
              )}

              {testOutput && (
                <pre className="p-3.5 rounded-xl bg-slate-950 text-emerald-300 text-[11px] font-mono overflow-x-auto max-h-64 border border-white/10">
                  {testOutput}
                </pre>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
