import type { ChepeApiConfig, ChepeModelDefinition, ThinkingDepth } from '../src/types.ts';
import { isModelInCooldown, MODEL_TEXT, MODEL_TEXT_FALLBACK } from './gemini.ts';
import { readStore, writeStore } from './store.ts';

export const BUILTIN_CHEPE_MODELS: ChepeModelDefinition[] = [
  {
    id: 'chepe-1',
    name: 'Chepe-1',
    tagline: 'Modelo principal equilibrado',
    description:
      'Modelo estándar oficial de Chepe AI para conversación general, programación, cálculo exacto y búsqueda web.',
    reasoningDepth: 'high',
    defaultWebSearch: false,
    capabilities: ['Texto', 'Código', 'Web', 'Matemáticas', 'Archivos'],
    systemPromptAddon:
      'Operas bajo el perfil Chepe-1 (equilibrado): combina claridad, profundidad práctica y respuestas bien estructuradas.',
    isCustom: false,
  },
  {
    id: 'chepe-1-pro',
    name: 'Chepe-1 Pro',
    tagline: 'Razonamiento profundo y arquitectura',
    description:
      'Optimizado para problemas complejos, ingeniería de software, análisis estratégico, auditoría lógica y matemáticas avanzadas.',
    reasoningDepth: 'xhigh',
    defaultWebSearch: false,
    capabilities: ['Razonamiento profundo', 'Arquitectura', 'STEM', 'Código avanzado'],
    systemPromptAddon:
      'Operas bajo el perfil Chepe-1 Pro: razona paso a paso con rigor técnico, evalúa casos borde y entrega soluciones completas y verificables.',
    isCustom: false,
  },
  {
    id: 'chepe-1-flash',
    name: 'Chepe-1 Rápido',
    tagline: 'Baja latencia y respuestas ágiles',
    description:
      'Diseñado para respuestas inmediatas, resúmenes ejecutivos, redacción de correos y lluvia de ideas en tiempo real.',
    reasoningDepth: 'low',
    defaultWebSearch: false,
    capabilities: ['Alta velocidad', 'Resúmenes', 'Redacción', 'Chat ágil'],
    systemPromptAddon:
      'Operas bajo el perfil Chepe-1 Rápido: sé directo, conciso, claro y orientado a la acción sin perder precisión.',
    isCustom: false,
  },
  {
    id: 'chepe-1-vision',
    name: 'Chepe-1 Visión',
    tagline: 'Especialista multimodal y OCR',
    description:
      'Enfocado en interpretar capturas de pantalla, fotografías, documentos PDF, facturas y diagramas técnicos.',
    reasoningDepth: 'high',
    defaultWebSearch: false,
    capabilities: ['Imágenes', 'OCR', 'PDF', 'Análisis visual'],
    systemPromptAddon:
      'Operas bajo el perfil Chepe-1 Visión: prioriza la lectura minuciosa de elementos visuales, tablas, texto en imágenes y detalles estructurales.',
    isCustom: false,
  },
];

export function getAllChepeModels(): ChepeModelDefinition[] {
  const store = readStore();
  return [...BUILTIN_CHEPE_MODELS, ...store.customModels];
}

export function getChepeApiConfig(): ChepeApiConfig {
  const store = readStore();
  return store.apiConfig;
}

export function updateChepeApiConfig(patch: Partial<ChepeApiConfig>): ChepeApiConfig {
  const store = readStore();
  const allModels = getAllChepeModels();

  if (typeof patch.defaultModelId === 'string') {
    const candidate = patch.defaultModelId.trim();
    if (allModels.some((m) => m.id === candidate)) {
      store.apiConfig.defaultModelId = candidate;
    }
  }
  if (typeof patch.apiEnabled === 'boolean') {
    store.apiConfig.apiEnabled = patch.apiEnabled;
  }

  writeStore(store);
  return store.apiConfig;
}

export function resolveChepeModel(
  modelId?: string,
  thinkingDepthOverride?: ThinkingDepth
): {
  chepeModel: ChepeModelDefinition;
  upstreamModel: string;
  fallbackModel: string;
} {
  const config = getChepeApiConfig();
  const allModels = getAllChepeModels();
  const requested =
    typeof modelId === 'string' && modelId.trim() ? modelId.trim() : config.defaultModelId;
  const found =
    allModels.find((m) => m.id === requested) ??
    allModels.find((m) => m.id === config.defaultModelId) ??
    BUILTIN_CHEPE_MODELS[0];

  const effectiveDepth = thinkingDepthOverride ?? found.reasoningDepth;
  const wantsDeepFlagship =
    (found.id === 'chepe-1-pro' || found.id === 'chepe-1-vision' || effectiveDepth === 'xhigh') &&
    effectiveDepth !== 'low';
  const useFlagshipPrimary = wantsDeepFlagship && !isModelInCooldown(MODEL_TEXT);

  return {
    chepeModel: found,
    upstreamModel: useFlagshipPrimary ? MODEL_TEXT : MODEL_TEXT_FALLBACK,
    fallbackModel: useFlagshipPrimary ? MODEL_TEXT_FALLBACK : MODEL_TEXT,
  };
}

export function createCustomChepeModel(input: {
  id?: string;
  name: string;
  tagline?: string;
  description?: string;
  reasoningDepth?: ThinkingDepth;
  defaultWebSearch?: boolean;
  systemPromptAddon?: string;
}): ChepeModelDefinition {
  const store = readStore();
  const cleanName = input.name.trim().slice(0, 48);
  const slugBase = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'custom';
  const id = input.id?.trim()
    ? input.id.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-')
    : `chepe-${slugBase}-${Date.now().toString(36).slice(-4)}`;

  if (BUILTIN_CHEPE_MODELS.some((m) => m.id === id)) {
    throw new Error('No puedes sobrescribir un identificador de modelo base de Chepe AI.');
  }

  const validDepths: ThinkingDepth[] = ['low', 'high', 'xhigh'];
  const reasoningDepth = validDepths.includes(input.reasoningDepth as ThinkingDepth)
    ? (input.reasoningDepth as ThinkingDepth)
    : 'high';

  const newModel: ChepeModelDefinition = {
    id,
    name: cleanName,
    tagline: (input.tagline ?? 'Modelo personalizado de Chepe AI').trim().slice(0, 80),
    description: (
      input.description ??
      'Modelo propio configurado por el usuario para flujos especializados.'
    )
      .trim()
      .slice(0, 260),
    reasoningDepth,
    defaultWebSearch: Boolean(input.defaultWebSearch),
    capabilities: ['Personalizado', 'REST API', reasoningDepth === 'xhigh' ? 'Profundo' : 'Texto'],
    systemPromptAddon: (input.systemPromptAddon ?? '').trim().slice(0, 2000),
    isCustom: true,
    createdAt: new Date().toISOString(),
  };

  const existingIdx = store.customModels.findIndex((m) => m.id === id);
  if (existingIdx >= 0) {
    store.customModels[existingIdx] = newModel;
  } else {
    store.customModels.push(newModel);
  }
  writeStore(store);
  return newModel;
}

export function deleteCustomChepeModel(id: string): boolean {
  const store = readStore();
  const prevLen = store.customModels.length;
  store.customModels = store.customModels.filter((m) => m.id !== id);
  if (store.apiConfig.defaultModelId === id) {
    store.apiConfig.defaultModelId = 'chepe-1';
  }
  writeStore(store);
  return store.customModels.length < prevLen;
}
