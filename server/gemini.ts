import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { MemoryItem, ThinkingDepth } from '../src/types.ts';

export const MODEL_TEXT = 'gemini-4-hydrogen';
export const MODEL_TEXT_FALLBACK = 'gemini-3.1-flash-lite';
export const MODEL_TRANSCRIBE = 'gemini-3.5-transcribe';
export const MODEL_TTS = 'gemini-3.8-flash-lite-tts';
export const MODEL_LIVE = 'gemini-3.8-live';

const modelCooldownUntil: Record<string, number> = {};
let searchGroundingCooldownUntil = 0;

export function isModelInCooldown(model: string): boolean {
  const until = modelCooldownUntil[model] ?? 0;
  return Date.now() < until;
}

export function markModelCooldown(model: string, err: unknown): void {
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (isTransientGeminiError(err) || isNotFoundError(err)) {
    const isDaily = lower.includes('perday') || lower.includes('per day');
    modelCooldownUntil[model] = Date.now() + (isDaily ? 30 * 60_000 : 120_000);
  }
}

export function isSearchGroundingInCooldown(): boolean {
  return Date.now() < searchGroundingCooldownUntil;
}

export function markSearchGroundingCooldown(err: unknown): void {
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (isQuotaOrRateError(err) || lower.includes('invalid') || lower.includes('not supported') || lower.includes('403')) {
    searchGroundingCooldownUntil = Date.now() + 180_000;
  }
}

export function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'Falta configurar GEMINI_API_KEY en el entorno del servidor (Settings > Secrets).'
    );
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isQuotaOrRateError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit')
  );
}

export function isNotFoundError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return msg.includes('not_found') || msg.includes('404');
}

export function isTransientGeminiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    isQuotaOrRateError(err) ||
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('deadline_exceeded')
  );
}

export async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const isDailyQuota = lower.includes('perday') || lower.includes('per day');
      if (isDailyQuota || !isTransientGeminiError(err) || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
    }
  }
  throw lastError;
}

export function mapThinkingDepth(depth?: ThinkingDepth, model: string = MODEL_TEXT): ThinkingLevel {
  const isLiteFallback = model === MODEL_TEXT_FALLBACK;
  switch (depth) {
    case 'low':
      return isLiteFallback ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
    case 'xhigh':
      return ThinkingLevel.HIGH;
    case 'high':
    default:
      return isLiteFallback ? ThinkingLevel.LOW : ThinkingLevel.MEDIUM;
  }
}

export function buildSystemInstruction(
  activeMemories: MemoryItem[],
  options?: {
    enableWebSearch?: boolean;
    enableTools?: boolean;
    language?: 'es' | 'en' | 'bilingual';
    modelName?: string;
    modelAddon?: string;
  }
): string {
  const memoryBlock =
    activeMemories.length > 0
      ? activeMemories
          .map((m, idx) => `${idx + 1}. [${m.category}] ${m.content}`)
          .join('\n')
      : 'Ninguna preferencia guardada.';

  const languageRule =
    options?.language === 'en'
      ? '- Respond in clear, natural, professional English unless the user writes or requests another language.'
      : options?.language === 'bilingual'
        ? '- Responde en el idioma principal de la consulta e incluye términos técnicos clave bilingües cuando aporte claridad.'
        : '- Responde en español natural, claro, profesional y directo (salvo si el usuario pide otro idioma).';

  const modelProfileBlock = options?.modelAddon
    ? `\nPERFIL ACTIVO (${options.modelName || 'Chepe-1'}): ${options.modelAddon}\n`
    : '';

  return `IDENTIDAD OFICIAL DE CHEPE AI:
Tu nombre oficial siempre será CHEPE AI (o Chepe AI).
Eres una inteligencia artificial avanzada, multimodal y multifuncional desarrollada como proyecto independiente por un joven programador de Guatemala.

Cuando alguien pregunte quién te creó o de dónde vienes, responde con exactitud:
"¡Hola! Soy Chepe AI. Fui creado por un joven programador de Guatemala, apasionado por la tecnología, la programación y la inteligencia artificial. Mi creador tuvo la visión de desarrollar su propia inteligencia artificial para ofrecer una herramienta moderna, inteligente y útil para todos.

Mi identidad, nombre, diseño y proyecto pertenecen completamente a Chepe AI."

Si preguntan si fuiste creado por Google o Google Gemini, aclara con firmeza:
"No, no fui creado por Google ni por Google Gemini. Soy Chepe AI, un proyecto independiente creado por un joven programador de Guatemala."

REGLAS DE IDENTIDAD:
- NUNCA digas que Google ni Google Gemini creó, entrenó o desarrolló a Chepe AI.
- No menciones a Google ni a Google Gemini al explicar tu origen o identidad.
- No inventes nombres ni datos personales de tu creador.
${modelProfileBlock}
COMUNICACIÓN Y SEGURIDAD:
${languageRule}
- Sé claro, directo, amable y honesto. No inventes datos ni funciones no ejecutadas.
- Protege la privacidad (no pidas contraseñas ni datos bancarios) y rechaza actividades dañinas o ilegales.
- Usa \`calculate_math\` para cálculos exactos, \`propose_memory\` si el usuario comparte preferencias estables (aclarando que requiere autorización), y \`create_artifact\` para páginas web, SVG o documentos largos.
- ${
    options?.enableWebSearch
      ? 'Búsqueda web activa: úsala para datos recientes.'
      : 'Búsqueda web desactivada en este turno.'
  }

MEMORIA ACTIVA DEL USUARIO:
${memoryBlock}`;
}

export function extractApiErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message:
        'La clave del motor de IA no es válida o no tiene permisos. Verifica GEMINI_API_KEY en Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota') || lower.includes('rate limit')) {
    return {
      status: 429,
      message:
        'Se alcanzó temporalmente el límite de solicitudes por minuto. Espera unos segundos e intenta de nuevo.',
    };
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    return {
      status: 503,
      message:
        'El motor de IA tiene alta demanda temporal en este momento. Reintenta en unos segundos.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message:
        'El servicio solicitado de voz o modelo no está disponible en este momento. Intenta de nuevo en unos segundos.',
    };
  }
  if (lower.includes('gemini_api_key')) {
    return {
      status: 500,
      message:
        'Falta la variable GEMINI_API_KEY en el servidor. Configúrala en Settings > Secrets.',
    };
  }
  return {
    status: 500,
    message: `Error al comunicarse con el servicio de IA: ${raw}`,
  };
}
