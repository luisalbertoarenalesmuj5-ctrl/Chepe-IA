import { Type, type FunctionDeclaration } from '@google/genai';
import { create, all } from 'mathjs';

const math = create(all, {
  number: 'number',
  precision: 14,
});

// Restrict dangerous/meta functions in mathjs parser for safety
const restrictedFunctions = ['import', 'createUnit', 'evaluate', 'parse', 'simplify', 'derivative'];

export function evaluateMathExpression(expression: string): {
  ok: boolean;
  expression: string;
  result?: string;
  type?: string;
  error?: string;
} {
  const cleaned = expression.trim();
  if (!cleaned || cleaned.length > 500) {
    return {
      ok: false,
      expression: cleaned,
      error: 'La expresión matemática está vacía o supera el límite permitido.',
    };
  }

  // Basic guard against unexpected JS-like syntax
  if (/[;{}]/.test(cleaned) && !cleaned.includes('[')) {
    return {
      ok: false,
      expression: cleaned,
      error: 'Sintaxis no permitida en la expresión.',
    };
  }

  for (const fn of restrictedFunctions) {
    if (fn !== 'simplify' && fn !== 'derivative' && new RegExp(`\\b${fn}\\s*\\(`).test(cleaned)) {
      return {
        ok: false,
        expression: cleaned,
        error: `Función no permitida: ${fn}`,
      };
    }
  }

  try {
    const evaluated = math.evaluate(cleaned);
    if (typeof evaluated === 'function') {
      return {
        ok: false,
        expression: cleaned,
        error: 'La expresión devolvió una función en lugar de un valor numérico o simbólico.',
      };
    }
    const formatted = math.format(evaluated, { precision: 12 });
    return {
      ok: true,
      expression: cleaned,
      result: String(formatted),
      type: typeof evaluated,
    };
  } catch (err) {
    return {
      ok: false,
      expression: cleaned,
      error: err instanceof Error ? err.message : 'No se pudo evaluar la expresión.',
    };
  }
}

export const calculateMathDeclaration: FunctionDeclaration = {
  name: 'calculate_math',
  description:
    'Evalúa expresiones matemáticas, científicas, trigonométricas, álgebra, matrices y conversiones de unidades con precisión exacta usando mathjs. Ejemplos: "sqrt(144) + 5^3", "125 km to miles", "sin(45 deg)", "det([[1,2],[3,4]])", "1500 * (1 + 0.08)^5".',
  parameters: {
    type: Type.OBJECT,
    properties: {
      expression: {
        type: Type.STRING,
        description: 'Expresión matemática válida para mathjs.',
      },
    },
    required: ['expression'],
  },
};

export const proposeMemoryDeclaration: FunctionDeclaration = {
  name: 'propose_memory',
  description:
    'Propone guardar una preferencia, dato de perfil, contexto de proyecto o instrucción recurrente en la memoria de CHEPE AI. Requiere autorización explícita del usuario en la interfaz antes de almacenarse.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      category: {
        type: Type.STRING,
        description: 'Categoría: "preferencia", "identidad", "proyecto" o "instruccion".',
      },
      content: {
        type: Type.STRING,
        description: 'Resumen breve y claro en español del dato o preferencia a recordar.',
      },
      reason: {
        type: Type.STRING,
        description: 'Breve motivo por el cual recordar esto será útil para el usuario.',
      },
    },
    required: ['category', 'content', 'reason'],
  },
};

export const createArtifactDeclaration: FunctionDeclaration = {
  name: 'create_artifact',
  description:
    'Crea un entregable estructurado (página web HTML autocontenida, código fuente, gráfico vectorial SVG o documento Markdown) para mostrarlo en el visor con vista previa y descarga.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: {
        type: Type.STRING,
        description: 'Título breve del artefacto.',
      },
      kind: {
        type: Type.STRING,
        description: 'Tipo: "html", "code", "svg" o "document".',
      },
      language: {
        type: Type.STRING,
        description: 'Lenguaje o formato, por ejemplo "html", "typescript", "python", "svg", "markdown".',
      },
      content: {
        type: Type.STRING,
        description: 'Código o contenido completo del artefacto.',
      },
    },
    required: ['title', 'kind', 'language', 'content'],
  },
};

export const allToolDeclarations: FunctionDeclaration[] = [
  calculateMathDeclaration,
  proposeMemoryDeclaration,
  createArtifactDeclaration,
];
