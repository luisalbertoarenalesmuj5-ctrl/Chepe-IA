import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { Modality, Type, type Content, type LiveServerMessage, type Part } from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  buildSystemInstruction,
  extractApiErrorMessage,
  getGeminiClient,
  isNotFoundError,
  isQuotaOrRateError,
  isSearchGroundingInCooldown,
  isTransientGeminiError,
  mapThinkingDepth,
  markModelCooldown,
  markSearchGroundingCooldown,
  MODEL_LIVE,
  MODEL_TEXT,
  MODEL_TEXT_FALLBACK,
  MODEL_TRANSCRIBE,
  MODEL_TTS,
  withGeminiRetry,
} from './server/gemini.ts';
import { searchLiveWeb } from './server/webSearch.ts';
import {
  createCustomChepeModel,
  deleteCustomChepeModel,
  getAllChepeModels,
  getChepeApiConfig,
  resolveChepeModel,
  updateChepeApiConfig,
} from './server/models.ts';
import {
  addAuthorizedMemory,
  appendMessagesToConversation,
  clearAllMemories,
  deleteMemory,
  getActiveMemories,
  getOrCreateConversation,
  readStore,
  updateMemory,
  updateProposalStatusInConversation,
  writeStore,
} from './server/store.ts';
import { allToolDeclarations, evaluateMathExpression } from './server/tools.ts';
import type {
  AttachmentPayload,
  ChatMessage,
  GroundingSource,
  MemoryItem,
  MemoryProposal,
  StudioKind,
  ThinkingDepth,
  ToolExecutionLog,
  WorkspaceArtifact,
} from './src/types.ts';

const app = express();
app.use(express.json({ limit: '25mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  const apiConfig = getChepeApiConfig();
  res.json({
    ok: true,
    hasApiKey: Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim()),
    hasChepeApiKey: Boolean(process.env.CHEPE_API_KEY?.trim()),
    chepeApi: {
      enabled: apiConfig.apiEnabled,
      defaultModelId: apiConfig.defaultModelId,
      modelCount: getAllChepeModels().length,
    },
    models: {
      text: MODEL_TEXT,
      transcribe: MODEL_TRANSCRIBE,
      tts: MODEL_TTS,
    },
  });
});

// ========================
// Conversations & Context
// ========================
app.get('/api/conversations', (_req, res) => {
  const store = readStore();
  res.json({ conversations: store.conversations });
});

app.post('/api/conversations', (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title : 'Nueva conversación';
  const conv = getOrCreateConversation(undefined, title);
  res.json({ conversation: conv });
});

app.delete('/api/conversations/:id', (req, res) => {
  const store = readStore();
  store.conversations = store.conversations.filter((c) => c.id !== req.params.id);
  writeStore(store);
  res.json({ ok: true });
});

// ========================
// Memory & Authorization
// ========================
app.get('/api/memory', (_req, res) => {
  const store = readStore();
  res.json({ memories: store.memories });
});

app.post('/api/memory', (req, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const category = (req.body?.category as MemoryItem['category']) || 'preferencia';
  const source = (req.body?.source as MemoryItem['source']) || 'manual';

  if (!content) {
    res.status(400).json({ error: 'El contenido de la memoria no puede estar vacío.' });
    return;
  }

  const validCategories: MemoryItem['category'][] = [
    'preferencia',
    'identidad',
    'proyecto',
    'instruccion',
  ];
  const normalizedCategory = validCategories.includes(category) ? category : 'preferencia';
  const item = addAuthorizedMemory({
    category: normalizedCategory,
    content,
    source,
  });
  res.json({ memory: item });
});

app.patch('/api/memory/:id', (req, res) => {
  const updated = updateMemory(req.params.id, {
    active: req.body?.active,
    content: req.body?.content,
    category: req.body?.category,
  });
  if (!updated) {
    res.status(404).json({ error: 'Elemento de memoria no encontrado.' });
    return;
  }
  res.json({ memory: updated });
});

app.delete('/api/memory/:id', (req, res) => {
  const removed = deleteMemory(req.params.id);
  if (!removed) {
    res.status(404).json({ error: 'Elemento de memoria no encontrado.' });
    return;
  }
  res.json({ ok: true });
});

app.delete('/api/memory', (_req, res) => {
  clearAllMemories();
  res.json({ ok: true });
});

app.post('/api/memory/proposal', (req, res) => {
  const { conversationId, messageId, proposalId, decision } = req.body ?? {};
  if (
    typeof conversationId !== 'string' ||
    typeof messageId !== 'string' ||
    typeof proposalId !== 'string' ||
    (decision !== 'approved' && decision !== 'rejected')
  ) {
    res.status(400).json({ error: 'Parámetros inválidos para resolver la propuesta de memoria.' });
    return;
  }

  const outcome = updateProposalStatusInConversation(
    conversationId,
    messageId,
    proposalId,
    decision
  );

  if (!outcome.updated) {
    res.status(404).json({ error: 'Propuesta de memoria no encontrada.' });
    return;
  }

  let savedMemory: MemoryItem | undefined;
  if (decision === 'approved' && outcome.proposalContent) {
    savedMemory = addAuthorizedMemory({
      category: outcome.proposalCategory ?? 'preferencia',
      content: outcome.proposalContent,
      source: 'chat_authorized',
    });
  }

  res.json({ ok: true, status: decision, savedMemory });
});

// ========================
// Calculator (mathjs)
// ========================
app.get('/api/calculator/history', (_req, res) => {
  const store = readStore();
  res.json({ history: store.calculatorHistory });
});

app.post('/api/calculator', (req, res) => {
  const expression = typeof req.body?.expression === 'string' ? req.body.expression : '';
  const evalResult = evaluateMathExpression(expression);
  if (!evalResult.ok) {
    res.status(400).json({ error: evalResult.error });
    return;
  }

  const store = readStore();
  const entry = {
    id: `calc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    expression: evalResult.expression,
    result: evalResult.result ?? '',
    timestamp: new Date().toISOString(),
  };
  store.calculatorHistory = [entry, ...store.calculatorHistory].slice(0, 50);
  writeStore(store);

  res.json({ entry });
});

app.delete('/api/calculator/history', (_req, res) => {
  const store = readStore();
  store.calculatorHistory = [];
  writeStore(store);
  res.json({ ok: true });
});

// ========================
// Main Multimodal Chat
// ========================
function buildAttachmentParts(attachments: AttachmentPayload[] = []): Part[] {
  const parts: Part[] = [];
  for (const att of attachments) {
    if (!att.base64Data) continue;
    const isTextLike =
      att.mimeType.startsWith('text/') ||
      att.mimeType === 'application/json' ||
      att.mimeType === 'application/javascript' ||
      att.mimeType === 'application/xml' ||
      /\.(md|txt|csv|json|ts|tsx|js|jsx|py|html|css|sql|yaml|yml)$/i.test(att.name);

    if (isTextLike) {
      try {
        const decoded = Buffer.from(att.base64Data, 'base64').toString('utf8');
        parts.push({
          text: `[Archivo adjunto: ${att.name} (${att.mimeType})]\n\`\`\`\n${decoded.slice(0, 80000)}\n\`\`\``,
        });
        continue;
      } catch {
        // Fallback to inlineData
      }
    }

    parts.push({
      inlineData: {
        mimeType: att.mimeType || 'application/octet-stream',
        data: att.base64Data,
      },
    });
  }
  return parts;
}

app.post('/api/chat', async (req, res) => {
  try {
    const {
      conversationId,
      message,
      attachments = [],
      options = {},
    }: {
      conversationId?: string;
      message?: string;
      attachments?: AttachmentPayload[];
      options?: {
        modelId?: string;
        thinkingDepth?: ThinkingDepth;
        enableWebSearch?: boolean;
        enableTools?: boolean;
        language?: 'es' | 'en' | 'bilingual';
      };
    } = req.body ?? {};

    const cleanMessage = (message ?? '').trim();
    if (!cleanMessage && attachments.length === 0) {
      res.status(400).json({ error: 'Escribe un mensaje o adjunta un archivo para continuar.' });
      return;
    }

    const ai = getGeminiClient();
    const conv = getOrCreateConversation(conversationId, cleanMessage || attachments[0]?.name);
    const activeMemories = getActiveMemories();

    const { chepeModel, upstreamModel, fallbackModel } = resolveChepeModel(
      options.modelId,
      options.thinkingDepth
    );
    const enableWebSearch =
      typeof options.enableWebSearch === 'boolean'
        ? options.enableWebSearch
        : chepeModel.defaultWebSearch;
    const enableTools = options.enableTools !== false;
    const thinkingDepth: ThinkingDepth = options.thinkingDepth ?? chepeModel.reasoningDepth;
    const language = options.language ?? 'es';

    // Build prior conversation history (last 10 messages for fast, focused context)
    const historyContents: Content[] = conv.messages.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }],
    }));

    const userParts: Part[] = [...buildAttachmentParts(attachments)];
    if (cleanMessage) {
      userParts.push({ text: cleanMessage });
    } else {
      userParts.push({ text: 'Analiza el archivo adjunto en detalle en español.' });
    }

    const contents: Content[] = [
      ...historyContents,
      { role: 'user', parts: userParts },
    ];

    const buildChatConfig = (
      modelName: string,
      useGoogleSearchTool: boolean,
      webContextActive: boolean = useGoogleSearchTool
    ) => {
      const stepTools: Array<Record<string, unknown>> = [];
      if (useGoogleSearchTool) {
        stepTools.push({ googleSearch: {} });
      }
      if (enableTools) {
        stepTools.push({ functionDeclarations: allToolDeclarations });
      }
      const cfg: Record<string, unknown> = {
        systemInstruction: buildSystemInstruction(activeMemories, {
          enableWebSearch: webContextActive,
          enableTools,
          language,
          modelName: chepeModel.name,
          modelAddon: chepeModel.systemPromptAddon,
        }),
        thinkingConfig: {
          thinkingLevel: mapThinkingDepth(thinkingDepth, modelName),
        },
      };
      if (stepTools.length > 0) {
        cfg.tools = stepTools;
        if (useGoogleSearchTool && enableTools) {
          cfg.toolConfig = { includeServerSideToolInvocations: true };
        }
      }
      return cfg;
    };

    let activeModel = upstreamModel;
    let actualWebSearch = enableWebSearch;
    let fallbackWebSources: GroundingSource[] = [];
    let fallbackWebContextBlock = '';

    const enrichContentsWithWebContext = (base: Content[], contextBlock: string): Content[] => {
      if (!contextBlock) return base;
      return base.map((item, idx) => {
        if (idx !== base.length - 1 || item.role !== 'user') return item;
        return {
          ...item,
          parts: [...(item.parts ?? []), { text: contextBlock }],
        };
      });
    };

    let useNativeSearch = enableWebSearch && !isSearchGroundingInCooldown();
    if (enableWebSearch && !useNativeSearch && cleanMessage) {
      const webRes = await searchLiveWeb(cleanMessage);
      if (webRes.results.length > 0) {
        fallbackWebSources = webRes.sources;
        fallbackWebContextBlock = webRes.contextBlock;
        actualWebSearch = true;
      } else {
        actualWebSearch = false;
      }
    }

    const generateChatStep = async (contentsToSend: Content[]) => {
      const candidates: Array<{ model: string; webSearch: boolean; retries: number }> = [];
      const pushCandidate = (model: string, webSearch: boolean, retries: number) => {
        if (!candidates.some((c) => c.model === model && c.webSearch === webSearch)) {
          candidates.push({ model, webSearch, retries });
        }
      };

      pushCandidate(activeModel, useNativeSearch, useNativeSearch ? 0 : 1);
      if (useNativeSearch) {
        pushCandidate(activeModel, false, 1);
      }
      pushCandidate(fallbackModel, false, 1);
      if (fallbackModel !== MODEL_TEXT_FALLBACK) {
        pushCandidate(MODEL_TEXT_FALLBACK, false, 1);
      }

      let lastErr: unknown;
      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        const isLast = i === candidates.length - 1;
        const effectiveContents =
          !cand.webSearch && fallbackWebContextBlock
            ? enrichContentsWithWebContext(contentsToSend, fallbackWebContextBlock)
            : contentsToSend;
        const webContextActive = cand.webSearch || Boolean(fallbackWebContextBlock);

        try {
          const resp = await withGeminiRetry(
            () =>
              ai.models.generateContent({
                model: cand.model,
                contents: effectiveContents,
                config: buildChatConfig(cand.model, cand.webSearch, webContextActive),
              }),
            cand.retries
          );
          activeModel = cand.model;
          actualWebSearch = cand.webSearch || fallbackWebSources.length > 0;
          return resp;
        } catch (err) {
          lastErr = err;
          const errMsg = err instanceof Error ? err.message : String(err);
          console.warn(
            `[CHEPE AI /api/chat] candidate failed (${cand.model}, webSearch=${cand.webSearch}):`,
            errMsg
          );
          if (cand.webSearch) {
            markSearchGroundingCooldown(err);
            useNativeSearch = false;
            if (!fallbackWebContextBlock && cleanMessage) {
              const webRes = await searchLiveWeb(cleanMessage);
              if (webRes.results.length > 0) {
                fallbackWebSources = webRes.sources;
                fallbackWebContextBlock = webRes.contextBlock;
              }
            }
          } else {
            markModelCooldown(cand.model, err);
          }
          if (!isLast && (isTransientGeminiError(err) || cand.webSearch)) {
            continue;
          }
          throw err;
        }
      }
      throw lastErr;
    };

    let response = await generateChatStep(contents);

    const toolLogs: ToolExecutionLog[] = [];
    const memoryProposals: MemoryProposal[] = [];
    let generatedArtifact: WorkspaceArtifact | undefined;

    // Multi-turn function calling loop (up to 4 iterations)
    let runningContents = [...contents];
    for (let step = 0; step < 4; step++) {
      const fnCalls = response.functionCalls;
      const modelContent = response.candidates?.[0]?.content;
      if (!fnCalls || fnCalls.length === 0 || !modelContent) {
        break;
      }

      const responseParts: Part[] = [];
      for (const call of fnCalls) {
        const callName = call.name ?? '';
        const args = (call.args ?? {}) as Record<string, unknown>;
        let fnOutput: Record<string, unknown> = { ok: true };

        if (callName === 'calculate_math') {
          const expr = String(args.expression ?? '');
          const calcRes = evaluateMathExpression(expr);
          fnOutput = calcRes.ok
            ? { ok: true, expression: calcRes.expression, result: calcRes.result }
            : { ok: false, error: calcRes.error };
          toolLogs.push({ name: 'calculate_math', input: { expression: expr }, output: fnOutput });
        } else if (callName === 'propose_memory') {
          const rawCat = String(args.category ?? 'preferencia');
          const validCats: MemoryProposal['category'][] = [
            'preferencia',
            'identidad',
            'proyecto',
            'instruccion',
          ];
          const category = validCats.includes(rawCat as MemoryProposal['category'])
            ? (rawCat as MemoryProposal['category'])
            : 'preferencia';
          const contentText = String(args.content ?? '').trim();
          const reason = String(args.reason ?? '').trim();
          if (contentText) {
            memoryProposals.push({
              id: `prop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              category,
              content: contentText,
              reason: reason || 'Útil para personalizar futuras respuestas.',
              status: 'pending',
            });
          }
          fnOutput = {
            ok: true,
            pendingUserAuthorization: true,
            message:
              'La propuesta de memoria fue enviada al usuario. Debe autorizarla manualmente antes de guardarse.',
          };
          toolLogs.push({ name: 'propose_memory', input: args, output: fnOutput });
        } else if (callName === 'create_artifact') {
          const rawKind = String(args.kind ?? 'code');
          const validKinds: WorkspaceArtifact['kind'][] = ['html', 'code', 'svg', 'document'];
          const kind = validKinds.includes(rawKind as WorkspaceArtifact['kind'])
            ? (rawKind as WorkspaceArtifact['kind'])
            : 'code';
          generatedArtifact = {
            id: `art_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: String(args.title ?? 'Entregable generado'),
            kind,
            language: String(args.language ?? kind),
            content: String(args.content ?? ''),
          };
          fnOutput = {
            ok: true,
            artifactTitle: generatedArtifact.title,
            kind: generatedArtifact.kind,
          };
          toolLogs.push({
            name: 'create_artifact',
            input: { title: generatedArtifact.title, kind: generatedArtifact.kind },
            output: fnOutput,
          });
        } else {
          fnOutput = { ok: false, error: `Herramienta desconocida: ${callName}` };
        }

        responseParts.push({
          functionResponse: {
            id: call.id,
            name: callName,
            response: fnOutput,
          },
        });
      }

      runningContents = [
        ...runningContents,
        modelContent,
        { role: 'user', parts: responseParts },
      ];

      response = await generateChatStep(runningContents);
    }

    // Extract Google Search grounding sources + live web fallback sources
    const sources: GroundingSource[] = [];
    const seenUris = new Set<string>();
    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    for (const chunk of chunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      if (web?.uri && !seenUris.has(web.uri)) {
        seenUris.add(web.uri);
        sources.push({
          uri: web.uri,
          title: web.title || web.uri,
        });
      }
    }
    for (const fbSrc of fallbackWebSources) {
      if (fbSrc.uri && !seenUris.has(fbSrc.uri)) {
        seenUris.add(fbSrc.uri);
        sources.push(fbSrc);
      }
    }

    const baseAssistantText =
      (response.text ?? '').trim() ||
      (generatedArtifact
        ? `He creado el entregable **${generatedArtifact.title}** y lo tienes listo para previsualizar y descargar.`
        : 'No obtuve una respuesta de texto del modelo.');

    const assistantText =
      enableWebSearch && !actualWebSearch
        ? `${baseAssistantText}\n\n---\n*Nota transparente: No fue posible obtener resultados de búsqueda web en vivo en este turno, por lo que respondí con mi conocimiento y herramientas locales.*`
        : baseAssistantText;

    const now = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      text: cleanMessage || `Adjunto: ${attachments.map((a) => a.name).join(', ')}`,
      createdAt: now,
      attachments: attachments.map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
        previewUrl: a.mimeType.startsWith('image/') ? a.previewUrl : undefined,
      })),
    };

    const assistantMsg: ChatMessage = {
      id: `msg_a_${Date.now() + 1}`,
      role: 'assistant',
      text: assistantText,
      createdAt: new Date().toISOString(),
      sources: sources.length > 0 ? sources : undefined,
      toolLogs: toolLogs.length > 0 ? toolLogs : undefined,
      memoryProposals: memoryProposals.length > 0 ? memoryProposals : undefined,
      artifact: generatedArtifact,
      thinkingDepth,
      usedWebSearch: actualWebSearch,
      modelId: chepeModel.id,
    };

    const updatedConv = appendMessagesToConversation(
      conv.id,
      [userMsg, assistantMsg],
      cleanMessage || attachments[0]?.name
    );

    res.json({
      conversation: updatedConv,
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      modelUsed: chepeModel.id,
    });
  } catch (err) {
    console.error('[CHEPE AI /api/chat]', err);
    const apiErr = extractApiErrorMessage(err);
    res.status(apiErr.status).json({ error: apiErr.message });
  }
});

// ========================
// Streaming Chat Endpoint (SSE)
// ========================
app.post('/api/chat/stream', async (req, res) => {
  const sendSse = (payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const {
      conversationId,
      message,
      attachments = [],
      options = {},
    }: {
      conversationId?: string;
      message?: string;
      attachments?: AttachmentPayload[];
      options?: {
        modelId?: string;
        thinkingDepth?: ThinkingDepth;
        enableWebSearch?: boolean;
        enableTools?: boolean;
        language?: 'es' | 'en' | 'bilingual';
      };
    } = req.body ?? {};

    const cleanMessage = (message ?? '').trim();
    if (!cleanMessage && attachments.length === 0) {
      res.status(400).json({ error: 'Escribe un mensaje o adjunta un archivo para continuar.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    if (!res.writableEnded) {
      res.write(': connected\n\n');
    }

    const ai = getGeminiClient();
    const conv = getOrCreateConversation(conversationId, cleanMessage || attachments[0]?.name);
    const activeMemories = getActiveMemories();

    const { chepeModel, upstreamModel, fallbackModel } = resolveChepeModel(
      options.modelId,
      options.thinkingDepth
    );
    const enableWebSearch =
      typeof options.enableWebSearch === 'boolean'
        ? options.enableWebSearch
        : chepeModel.defaultWebSearch;
    const enableTools = options.enableTools !== false;
    const thinkingDepth: ThinkingDepth = options.thinkingDepth ?? chepeModel.reasoningDepth;
    const language = options.language ?? 'es';

    const historyContents: Content[] = conv.messages.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }],
    }));

    const userParts: Part[] = [...buildAttachmentParts(attachments)];
    userParts.push({
      text: cleanMessage || 'Analiza el archivo adjunto en detalle en español.',
    });

    const contents: Content[] = [
      ...historyContents,
      { role: 'user', parts: userParts },
    ];

    const buildChatConfig = (
      modelName: string,
      useGoogleSearchTool: boolean,
      webContextActive: boolean = useGoogleSearchTool
    ) => {
      const stepTools: Array<Record<string, unknown>> = [];
      if (useGoogleSearchTool) {
        stepTools.push({ googleSearch: {} });
      }
      if (enableTools) {
        stepTools.push({ functionDeclarations: allToolDeclarations });
      }
      const cfg: Record<string, unknown> = {
        systemInstruction: buildSystemInstruction(activeMemories, {
          enableWebSearch: webContextActive,
          enableTools,
          language,
          modelName: chepeModel.name,
          modelAddon: chepeModel.systemPromptAddon,
        }),
        thinkingConfig: {
          thinkingLevel: mapThinkingDepth(thinkingDepth, modelName),
        },
      };
      if (stepTools.length > 0) {
        cfg.tools = stepTools;
        if (useGoogleSearchTool && enableTools) {
          cfg.toolConfig = { includeServerSideToolInvocations: true };
        }
      }
      return cfg;
    };

    let activeModel = upstreamModel;
    let actualWebSearch = enableWebSearch;
    let fallbackWebSources: GroundingSource[] = [];
    let fallbackWebContextBlock = '';

    const enrichContentsWithWebContext = (base: Content[], contextBlock: string): Content[] => {
      if (!contextBlock) return base;
      return base.map((item, idx) => {
        if (idx !== base.length - 1 || item.role !== 'user') return item;
        return {
          ...item,
          parts: [...(item.parts ?? []), { text: contextBlock }],
        };
      });
    };

    let useNativeSearch = enableWebSearch && !isSearchGroundingInCooldown();
    if (enableWebSearch && !useNativeSearch && cleanMessage) {
      const webRes = await searchLiveWeb(cleanMessage);
      if (webRes.results.length > 0) {
        fallbackWebSources = webRes.sources;
        fallbackWebContextBlock = webRes.contextBlock;
        actualWebSearch = true;
      } else {
        actualWebSearch = false;
      }
    }

    const streamStep = async (contentsToSend: Content[]) => {
      const candidates: Array<{ model: string; webSearch: boolean }> = [];
      const pushCandidate = (model: string, webSearch: boolean) => {
        if (!candidates.some((c) => c.model === model && c.webSearch === webSearch)) {
          candidates.push({ model, webSearch });
        }
      };

      pushCandidate(activeModel, useNativeSearch);
      if (useNativeSearch) {
        pushCandidate(activeModel, false);
      }
      pushCandidate(fallbackModel, false);
      if (fallbackModel !== MODEL_TEXT_FALLBACK) {
        pushCandidate(MODEL_TEXT_FALLBACK, false);
      }

      let lastErr: unknown;
      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        const isLast = i === candidates.length - 1;
        let streamedChars = 0;
        const effectiveContents =
          !cand.webSearch && fallbackWebContextBlock
            ? enrichContentsWithWebContext(contentsToSend, fallbackWebContextBlock)
            : contentsToSend;
        const webContextActive = cand.webSearch || Boolean(fallbackWebContextBlock);

        try {
          const stream = await ai.models.generateContentStream({
            model: cand.model,
            contents: effectiveContents,
            config: buildChatConfig(cand.model, cand.webSearch, webContextActive),
          });

          let stepText = '';
          const collectedFnCalls: Array<{
            id?: string;
            name?: string;
            args?: Record<string, unknown>;
          }> = [];
          const collectedParts: Part[] = [];
          const collectedSources: GroundingSource[] = [];
          const seenUris = new Set<string>();

          for await (const chunk of stream) {
            const delta = chunk.text ?? '';
            if (delta) {
              stepText += delta;
              streamedChars += delta.length;
              sendSse({ type: 'delta', text: delta });
            }

            if (chunk.functionCalls && chunk.functionCalls.length > 0) {
              for (const call of chunk.functionCalls) {
                collectedFnCalls.push({
                  id: call.id,
                  name: call.name,
                  args: (call.args ?? {}) as Record<string, unknown>,
                });
              }
            }

            const candParts = chunk.candidates?.[0]?.content?.parts;
            if (candParts && candParts.length > 0) {
              for (const p of candParts) {
                collectedParts.push(p);
              }
            }

            const chunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
            for (const gChunk of chunks) {
              const web = (gChunk as { web?: { uri?: string; title?: string } }).web;
              if (web?.uri && !seenUris.has(web.uri)) {
                seenUris.add(web.uri);
                collectedSources.push({ uri: web.uri, title: web.title || web.uri });
              }
            }
          }

          for (const fbSrc of fallbackWebSources) {
            if (fbSrc.uri && !seenUris.has(fbSrc.uri)) {
              seenUris.add(fbSrc.uri);
              collectedSources.push(fbSrc);
            }
          }

          activeModel = cand.model;
          actualWebSearch = cand.webSearch || fallbackWebSources.length > 0;
          return {
            text: stepText,
            functionCalls: collectedFnCalls,
            modelContent:
              collectedParts.length > 0
                ? ({ role: 'model', parts: collectedParts } as Content)
                : undefined,
            sources: collectedSources,
          };
        } catch (err) {
          lastErr = err;
          console.warn(
            `[CHEPE AI /api/chat/stream] candidate failed (${cand.model}, webSearch=${cand.webSearch}):`,
            err instanceof Error ? err.message : String(err)
          );
          if (cand.webSearch) {
            markSearchGroundingCooldown(err);
            useNativeSearch = false;
            if (!fallbackWebContextBlock && cleanMessage) {
              const webRes = await searchLiveWeb(cleanMessage);
              if (webRes.results.length > 0) {
                fallbackWebSources = webRes.sources;
                fallbackWebContextBlock = webRes.contextBlock;
              }
            }
          } else {
            markModelCooldown(cand.model, err);
          }
          if (streamedChars === 0 && !isLast && (isTransientGeminiError(err) || cand.webSearch)) {
            continue;
          }
          throw err;
        }
      }
      throw lastErr;
    };

    const toolLogs: ToolExecutionLog[] = [];
    const memoryProposals: MemoryProposal[] = [];
    let generatedArtifact: WorkspaceArtifact | undefined;
    let combinedText = '';
    let finalSources: GroundingSource[] = [];
    let runningContents = [...contents];

    for (let step = 0; step < 4; step++) {
      const result = await streamStep(runningContents);
      if (result.text) {
        combinedText += result.text;
      }
      if (result.sources.length > 0) {
        finalSources = result.sources;
      }

      if (result.functionCalls.length === 0 || !result.modelContent) {
        break;
      }

      const responseParts: Part[] = [];
      for (const call of result.functionCalls) {
        const callName = call.name ?? '';
        const args = call.args ?? {};
        let fnOutput: Record<string, unknown> = { ok: true };

        if (callName === 'calculate_math') {
          const expr = String(args.expression ?? '');
          const calcRes = evaluateMathExpression(expr);
          fnOutput = calcRes.ok
            ? { ok: true, expression: calcRes.expression, result: calcRes.result }
            : { ok: false, error: calcRes.error };
          toolLogs.push({ name: 'calculate_math', input: { expression: expr }, output: fnOutput });
        } else if (callName === 'propose_memory') {
          const rawCat = String(args.category ?? 'preferencia');
          const validCats: MemoryProposal['category'][] = [
            'preferencia',
            'identidad',
            'proyecto',
            'instruccion',
          ];
          const category = validCats.includes(rawCat as MemoryProposal['category'])
            ? (rawCat as MemoryProposal['category'])
            : 'preferencia';
          const contentText = String(args.content ?? '').trim();
          const reason = String(args.reason ?? '').trim();
          if (contentText) {
            memoryProposals.push({
              id: `prop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              category,
              content: contentText,
              reason: reason || 'Útil para personalizar futuras respuestas.',
              status: 'pending',
            });
          }
          fnOutput = {
            ok: true,
            pendingUserAuthorization: true,
            message:
              'La propuesta de memoria fue enviada al usuario. Debe autorizarla manualmente antes de guardarse.',
          };
          toolLogs.push({ name: 'propose_memory', input: args, output: fnOutput });
        } else if (callName === 'create_artifact') {
          const rawKind = String(args.kind ?? 'code');
          const validKinds: WorkspaceArtifact['kind'][] = ['html', 'code', 'svg', 'document'];
          const kind = validKinds.includes(rawKind as WorkspaceArtifact['kind'])
            ? (rawKind as WorkspaceArtifact['kind'])
            : 'code';
          generatedArtifact = {
            id: `art_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: String(args.title ?? 'Entregable generado'),
            kind,
            language: String(args.language ?? kind),
            content: String(args.content ?? ''),
          };
          fnOutput = {
            ok: true,
            artifactTitle: generatedArtifact.title,
            kind: generatedArtifact.kind,
          };
          toolLogs.push({
            name: 'create_artifact',
            input: { title: generatedArtifact.title, kind: generatedArtifact.kind },
            output: fnOutput,
          });
        } else {
          fnOutput = { ok: false, error: `Herramienta desconocida: ${callName}` };
        }

        responseParts.push({
          functionResponse: {
            id: call.id,
            name: callName,
            response: fnOutput,
          },
        });
      }

      runningContents = [
        ...runningContents,
        result.modelContent,
        { role: 'user', parts: responseParts },
      ];
    }

    const baseAssistantText =
      combinedText.trim() ||
      (generatedArtifact
        ? `He creado el entregable **${generatedArtifact.title}** y lo tienes listo para previsualizar y descargar.`
        : 'No obtuve una respuesta de texto del modelo.');

    const assistantText =
      enableWebSearch && !actualWebSearch
        ? `${baseAssistantText}\n\n---\n*Nota transparente: No fue posible obtener resultados de búsqueda web en vivo en este turno, por lo que respondí con mi conocimiento y herramientas locales.*`
        : baseAssistantText;

    const now = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      text: cleanMessage || `Adjunto: ${attachments.map((a) => a.name).join(', ')}`,
      createdAt: now,
      attachments: attachments.map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
        previewUrl: a.mimeType.startsWith('image/') ? a.previewUrl : undefined,
      })),
    };

    const assistantMsg: ChatMessage = {
      id: `msg_a_${Date.now() + 1}`,
      role: 'assistant',
      text: assistantText,
      createdAt: new Date().toISOString(),
      sources: finalSources.length > 0 ? finalSources : undefined,
      toolLogs: toolLogs.length > 0 ? toolLogs : undefined,
      memoryProposals: memoryProposals.length > 0 ? memoryProposals : undefined,
      artifact: generatedArtifact,
      thinkingDepth,
      usedWebSearch: actualWebSearch,
      modelId: chepeModel.id,
    };

    const updatedConv = appendMessagesToConversation(
      conv.id,
      [userMsg, assistantMsg],
      cleanMessage || attachments[0]?.name
    );

    sendSse({
      type: 'done',
      conversation: updatedConv,
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      modelUsed: chepeModel.id,
    });
    res.end();
  } catch (err) {
    console.error('[CHEPE AI /api/chat/stream]', err);
    const apiErr = extractApiErrorMessage(err);
    if (!res.headersSent) {
      res.status(apiErr.status).json({ error: apiErr.message });
    } else {
      sendSse({ type: 'error', error: apiErr.message });
      res.end();
    }
  }
});

// ========================
// Creative Studio Endpoint
// ========================
app.post('/api/studio/generate', async (req, res) => {
  try {
    const {
      kind,
      prompt,
      language,
      extraContext,
    }: {
      kind: StudioKind;
      prompt: string;
      language?: string;
      extraContext?: string;
    } = req.body ?? {};

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Describe lo que deseas crear antes de generar.' });
      return;
    }

    const ai = getGeminiClient();
    const activeMemories = getActiveMemories();

    const kindInstructions: Record<StudioKind, string> = {
      web: `Crea una página web o mini-aplicación web completa, moderna, responsiva y totalmente funcional en un único documento HTML5 autocontenido (con CSS y JavaScript embebidos en el mismo HTML para que funcione en vista previa inmediata). Responde ÚNICAMENTE con un objeto JSON válido con las claves: {"title": string, "language": "html", "summary": string, "code": string}.`,
      code: `Escribe código limpio, tipado, bien estructurado y listo para producción en ${language || 'TypeScript'}. Responde ÚNICAMENTE con un objeto JSON válido con las claves: {"title": string, "language": string, "summary": string, "code": string}.`,
      document: `Redacta un documento profesional bien estructurado en Markdown (con encabezados claros, tablas si aportan valor y recomendaciones accionables). Responde ÚNICAMENTE con un objeto JSON válido con las claves: {"title": string, "language": "markdown", "summary": string, "code": string}.`,
      story: `Escribe una historia original, inmersiva y bien narrada en español en formato Markdown. Responde ÚNICAMENTE con un objeto JSON válido con las claves: {"title": string, "language": "markdown", "summary": string, "code": string}.`,
      video_script: `Crea un guion profesional y storyboard detallado para video (incluyendo escenas, tiempos estimados, voz en off, texto en pantalla, encuadre visual y música/sonido sugerido) en formato Markdown con tabla de escenas. Responde ÚNICAMENTE con un objeto JSON válido con las claves: {"title": string, "language": "markdown", "summary": string, "code": string}.`,
      vector: `Diseña una ilustración o diagrama vectorial SVG de alta calidad estética, limpio y autocontenido (con viewBox explícito, por ejemplo viewBox="0 0 800 500", formas geométricas limpias, tipografía legible y paleta cuidada). Responde ÚNICAMENTE con un objeto JSON válido con las claves: {"title": string, "language": "svg", "summary": string, "code": string} donde "code" sea exclusivamente el código <svg ...>...</svg> válido.`,
    };

    const fullPrompt = `${kindInstructions[kind] || kindInstructions.code}

SOLICITUD DEL USUARIO:
${prompt.trim()}
${extraContext ? `\nCONTEXTO ADICIONAL:\n${extraContext.trim()}` : ''}`;

    const runStudioWithModel = (modelName: string, retries: number) =>
      withGeminiRetry(
        () =>
          ai.models.generateContent({
            model: modelName,
            contents: fullPrompt,
            config: {
              systemInstruction: buildSystemInstruction(activeMemories),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  language: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  code: { type: Type.STRING },
                },
                required: ['title', 'language', 'summary', 'code'],
              },
              thinkingConfig: { thinkingLevel: mapThinkingDepth('low', modelName) },
            },
          }),
        retries
      );

    let response;
    try {
      response = await runStudioWithModel(MODEL_TEXT, 1);
    } catch (err) {
      if (isTransientGeminiError(err)) {
        response = await runStudioWithModel(MODEL_TEXT_FALLBACK, 2);
      } else {
        throw err;
      }
    }

    let rawText = (response.text ?? '{}').trim();
    if (rawText.startsWith('```')) {
      rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    }
    const parsed = JSON.parse(rawText) as {
      title?: string;
      language?: string;
      summary?: string;
      code?: string;
    };

    res.json({
      artifact: {
        id: `studio_${Date.now()}`,
        title: parsed.title || 'Creación de CHEPE AI',
        kind: kind === 'web' ? 'html' : kind === 'vector' ? 'svg' : kind === 'code' ? 'code' : 'document',
        language: parsed.language || (kind === 'web' ? 'html' : kind === 'vector' ? 'svg' : 'markdown'),
        content: parsed.code || '',
      },
      summary: parsed.summary || 'Contenido generado correctamente.',
    });
  } catch (err) {
    console.error('[CHEPE AI /api/studio/generate]', err);
    const apiErr = extractApiErrorMessage(err);
    res.status(apiErr.status).json({ error: apiErr.message });
  }
});

// ========================
// Multimodal File Analyzer
// ========================
app.post('/api/analyze', async (req, res) => {
  try {
    const {
      attachment,
      mode = 'general',
      question = '',
    }: {
      attachment?: AttachmentPayload;
      mode?: string;
      question?: string;
    } = req.body ?? {};

    if (!attachment || !attachment.base64Data) {
      res.status(400).json({ error: 'Debes subir o pegar un archivo primero.' });
      return;
    }

    const ai = getGeminiClient();

    // Audio files route through gemini-3.5-transcribe first, with fallback to lite model on quota limits
    if (attachment.mimeType.startsWith('audio/')) {
      const audioContents = {
        parts: [
          {
            inlineData: {
              mimeType: attachment.mimeType,
              data: attachment.base64Data,
            },
          },
          {
            text: question.trim()
              ? `Transcribe este audio con precisión y además responde: ${question}`
              : 'Transcribe este audio con precisión en su idioma original e incluye un breve resumen en español.',
          },
        ],
      };
      const transcribeCandidates: Array<{ model: string; apiVersion?: string }> = [
        { model: MODEL_TRANSCRIBE, apiVersion: undefined },
        { model: MODEL_TRANSCRIBE, apiVersion: 'v1alpha' },
        { model: MODEL_TEXT_FALLBACK, apiVersion: undefined },
        { model: MODEL_TEXT, apiVersion: undefined },
      ];
      let modelUsed = MODEL_TRANSCRIBE;
      let transcribeResp;
      let lastAudioErr: unknown;
      for (let i = 0; i < transcribeCandidates.length; i++) {
        const cand = transcribeCandidates[i];
        try {
          const client = getGeminiClient(cand.apiVersion);
          transcribeResp = await withGeminiRetry(
            () => client.models.generateContent({ model: cand.model, contents: audioContents }),
            1
          );
          modelUsed = cand.model;
          break;
        } catch (err) {
          lastAudioErr = err;
          if (i < transcribeCandidates.length - 1 && (isTransientGeminiError(err) || isNotFoundError(err))) {
            continue;
          }
          throw err;
        }
      }
      if (!transcribeResp) throw lastAudioErr;
      res.json({
        analysis: transcribeResp.text ?? 'No se detectó contenido hablado en el audio.',
        modelUsed,
      });
      return;
    }

    const modePrompts: Record<string, string> = {
      general:
        'Analiza este archivo de forma completa, clara y estructurada en español. Describe su contenido, puntos clave y observaciones relevantes.',
      ocr:
        'Extrae todo el texto visible (OCR) con la máxima fidelidad posible, preservando estructura, listas y tablas en Markdown.',
      data:
        'Extrae datos estructurados, cifras clave, fechas, entidades y organízalos en tablas Markdown claras.',
      code:
        'Analiza este documento o código: explica qué hace, detecta posibles errores o mejoras y resume su arquitectura.',
      custom: question.trim() || 'Analiza este archivo en español.',
    };

    const parts = [
      ...buildAttachmentParts([attachment]),
      {
        text: `${modePrompts[mode] || modePrompts.general}${
          question.trim() && mode !== 'custom' ? `\n\nPregunta adicional del usuario: ${question.trim()}` : ''
        }`,
      },
    ];

    const analyzeWithModel = (modelName: string, retries: number) =>
      withGeminiRetry(
        () =>
          ai.models.generateContent({
            model: modelName,
            contents: { parts },
            config: {
              systemInstruction: buildSystemInstruction(getActiveMemories()),
              thinkingConfig: { thinkingLevel: mapThinkingDepth('high', modelName) },
            },
          }),
        retries
      );

    let modelUsed = MODEL_TEXT;
    let response;
    try {
      response = await analyzeWithModel(MODEL_TEXT, 1);
    } catch (err) {
      if (isTransientGeminiError(err) || isNotFoundError(err)) {
        modelUsed = MODEL_TEXT_FALLBACK;
        response = await analyzeWithModel(MODEL_TEXT_FALLBACK, 2);
      } else {
        throw err;
      }
    }

    res.json({
      analysis: response.text ?? 'No fue posible extraer análisis del archivo.',
      modelUsed,
    });
  } catch (err) {
    console.error('[CHEPE AI /api/analyze]', err);
    const apiErr = extractApiErrorMessage(err);
    res.status(apiErr.status).json({ error: apiErr.message });
  }
});

// ========================
// Audio Transcription (STT)
// ========================
app.post('/api/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType = 'audio/webm' } = req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'No se recibió audio para transcribir.' });
      return;
    }

    const transcribeContents = {
      parts: [
        {
          inlineData: {
            mimeType,
            data: audioBase64,
          },
        },
        {
          text: 'Transcribe exactamente lo que dice la persona en el audio. Devuelve únicamente el texto transcrito sin comentarios adicionales.',
        },
      ],
    };

    const candidates: Array<{ model: string; apiVersion?: string }> = [
      { model: MODEL_TRANSCRIBE, apiVersion: undefined },
      { model: MODEL_TRANSCRIBE, apiVersion: 'v1alpha' },
      { model: MODEL_TEXT_FALLBACK, apiVersion: undefined },
      { model: MODEL_TEXT, apiVersion: undefined },
    ];

    let response;
    let lastErr: unknown;
    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      try {
        const client = getGeminiClient(cand.apiVersion);
        response = await withGeminiRetry(
          () => client.models.generateContent({ model: cand.model, contents: transcribeContents }),
          1
        );
        break;
      } catch (err) {
        lastErr = err;
        if (i < candidates.length - 1 && (isTransientGeminiError(err) || isNotFoundError(err))) {
          continue;
        }
        throw err;
      }
    }
    if (!response) throw lastErr;

    res.json({ text: (response.text ?? '').trim() });
  } catch (err) {
    console.error('[CHEPE AI /api/transcribe]', err);
    const apiErr = extractApiErrorMessage(err);
    res.status(apiErr.status).json({ error: apiErr.message });
  }
});

// ========================
// Text-to-Speech (TTS)
// ========================
function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' [bloque de código omitido en lectura] ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_~|-]{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2400);
}

const ttsCooldownUntil: Record<string, number> = {};

app.post('/api/tts', async (req, res) => {
  try {
    const {
      text,
      voiceName = 'Kore',
      style = 'Voz natural, cálida, clara y profesional en español',
    } = req.body ?? {};

    const spokenText = cleanTextForSpeech(typeof text === 'string' ? text : '');
    if (!spokenText) {
      res.status(400).json({ error: 'No hay texto válido para convertir a voz.' });
      return;
    }

    const validVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
    const selectedVoice = validVoices.includes(voiceName) ? voiceName : 'Kore';

    const now = Date.now();
    const ttsModels = [MODEL_TTS, 'gemini-3.8-flash-tts'];
    const availableModels = ttsModels.filter((m) => (ttsCooldownUntil[m] ?? 0) <= now);

    let base64Audio: string | undefined;
    let detectedMime: string | undefined;
    let lastErr: unknown;

    for (const modelName of availableModels) {
      try {
        const out = await withGeminiRetry(async () => {
          const aiAlpha = getGeminiClient('v1alpha');
          const resp = await aiAlpha.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts: [{ text: spokenText, speechMetadata: { style } }] }],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: selectedVoice } } },
            },
          });
          const part = resp.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
          return { audioBase64: part?.inlineData?.data, mimeType: part?.inlineData?.mimeType };
        }, 1);

        if (out.audioBase64) {
          base64Audio = out.audioBase64;
          detectedMime = out.mimeType;
          break;
        }
      } catch (err) {
        lastErr = err;
        if (isQuotaOrRateError(err)) {
          ttsCooldownUntil[modelName] = Date.now() + 15 * 60 * 1000;
        }
      }
    }

    if (!base64Audio) {
      if (availableModels.length === 0 || (lastErr && isQuotaOrRateError(lastErr))) {
        res.json({
          audioBase64: null,
          useBrowserSpeech: true,
          notice: 'Se alcanzó el límite diario de voz en la nube; reproduciendo con la voz del navegador.',
        });
        return;
      }
      throw lastErr || new Error('El servicio de voz no devolvió audio.');
    }

    res.json({
      audioBase64: base64Audio,
      mimeType: detectedMime || 'audio/wav',
    });
  } catch (err) {
    console.error('[CHEPE AI /api/tts]', err);
    const apiErr = extractApiErrorMessage(err);
    res.status(apiErr.status).json({ error: apiErr.message });
  }
});

// ========================
// Persist Live Voice Transcripts
// ========================
app.post('/api/conversations/voice-log', (req, res) => {
  const {
    conversationId,
    turns,
  }: {
    conversationId?: string;
    turns?: Array<{ role: 'user' | 'assistant'; text: string }>;
  } = req.body ?? {};

  if (!Array.isArray(turns) || turns.length === 0) {
    res.status(400).json({ error: 'No hay turnos de voz para guardar.' });
    return;
  }

  const validTurns = turns.filter(
    (t) => (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string' && t.text.trim()
  );
  if (validTurns.length === 0) {
    res.json({ ok: true });
    return;
  }

  const firstTitle = validTurns[0]?.text.trim().slice(0, 56) || 'Conversación por voz';
  const conv = getOrCreateConversation(conversationId, firstTitle);
  const now = Date.now();
  const messages: ChatMessage[] = validTurns.map((t, i) => ({
    id: `msg_voice_${now}_${i}`,
    role: t.role,
    text: t.text.trim(),
    createdAt: new Date(now + i).toISOString(),
  }));

  const updated = appendMessagesToConversation(conv.id, messages, firstTitle);
  res.json({ conversation: updated });
});

// ========================
// Gmail Workspace Integration (Bearer token from client Firebase Auth)
// ========================
function extractBearerToken(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

function decodeBase64Url(input: string): string {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(base64, 'base64').toString('utf8');
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
}

function extractEmailBodyText(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (payload.parts && payload.parts.length > 0) {
    for (const part of payload.parts) {
      const text = extractEmailBodyText(part);
      if (text) return text;
    }
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return decodeBase64Url(payload.body.data)
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  return '';
}

app.get('/api/gmail/messages', async (req, res) => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Falta el token de acceso de Gmail. Inicia sesión con Google.' });
    return;
  }

  try {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const maxResults = Math.min(Number(req.query.maxResults) || 12, 20);
    const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
    listUrl.searchParams.set('maxResults', String(maxResults));
    if (query) listUrl.searchParams.set('q', query);

    const listResp = await fetch(listUrl.toString(), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const listData = (await listResp.json()) as {
      messages?: Array<{ id: string; threadId: string }>;
      error?: { message?: string; code?: number };
    };

    if (!listResp.ok) {
      res.status(listResp.status).json({
        error: listData.error?.message || 'No se pudieron consultar los correos de Gmail.',
      });
      return;
    }

    const items = listData.messages ?? [];
    const details = await Promise.all(
      items.map(async (item) => {
        const msgUrl = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}`);
        msgUrl.searchParams.set('format', 'metadata');
        msgUrl.searchParams.append('metadataHeaders', 'Subject');
        msgUrl.searchParams.append('metadataHeaders', 'From');
        msgUrl.searchParams.append('metadataHeaders', 'Date');

        const msgResp = await fetch(msgUrl.toString(), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!msgResp.ok) return null;
        const msgJson = (await msgResp.json()) as {
          id: string;
          threadId: string;
          snippet?: string;
          labelIds?: string[];
          payload?: { headers?: Array<{ name: string; value: string }> };
        };
        const headers = msgJson.payload?.headers ?? [];
        const getHeader = (name: string) =>
          headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

        return {
          id: msgJson.id,
          threadId: msgJson.threadId,
          subject: getHeader('Subject') || '(Sin asunto)',
          from: getHeader('From') || 'Remitente desconocido',
          date: getHeader('Date') || '',
          snippet: msgJson.snippet || '',
          unread: Boolean(msgJson.labelIds?.includes('UNREAD')),
        };
      })
    );

    res.json({ messages: details.filter(Boolean) });
  } catch (err) {
    console.error('[CHEPE AI /api/gmail/messages]', err);
    res.status(500).json({ error: 'Error al consultar la bandeja de Gmail.' });
  }
});

app.get('/api/gmail/messages/:id', async (req, res) => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Falta el token de acceso de Gmail.' });
    return;
  }

  try {
    const resp = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(req.params.id)}?format=full`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const data = (await resp.json()) as {
      id: string;
      threadId: string;
      snippet?: string;
      payload?: GmailPayloadPart & { headers?: Array<{ name: string; value: string }> };
      error?: { message?: string };
    };

    if (!resp.ok) {
      res.status(resp.status).json({
        error: data.error?.message || 'No se pudo cargar el mensaje completo.',
      });
      return;
    }

    const headers = data.payload?.headers ?? [];
    const getHeader = (name: string) =>
      headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

    const bodyText = extractEmailBodyText(data.payload) || data.snippet || '';

    res.json({
      id: data.id,
      threadId: data.threadId,
      subject: getHeader('Subject') || '(Sin asunto)',
      from: getHeader('From') || '',
      to: getHeader('To') || '',
      date: getHeader('Date') || '',
      snippet: data.snippet || '',
      body: bodyText.slice(0, 15000),
    });
  } catch (err) {
    console.error('[CHEPE AI /api/gmail/messages/:id]', err);
    res.status(500).json({ error: 'Error al leer el correo seleccionado.' });
  }
});

app.post('/api/gmail/send', async (req, res) => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Falta el token de acceso de Gmail.' });
    return;
  }

  try {
    const rawTo = typeof req.body?.to === 'string' ? req.body.to.replace(/[\r\n]+/g, ' ').trim() : '';
    const rawSubject =
      typeof req.body?.subject === 'string' ? req.body.subject.replace(/[\r\n]+/g, ' ').trim() : '';
    const rawBody = typeof req.body?.body === 'string' ? req.body.body.trim() : '';

    if (!rawTo || !rawTo.includes('@')) {
      res.status(400).json({ error: 'Ingresa una dirección de correo destinataria válida.' });
      return;
    }
    if (!rawSubject) {
      res.status(400).json({ error: 'El asunto del correo no puede estar vacío.' });
      return;
    }
    if (!rawBody) {
      res.status(400).json({ error: 'El cuerpo del correo no puede estar vacío.' });
      return;
    }

    const encodedSubject = `=?UTF-8?B?${Buffer.from(rawSubject, 'utf8').toString('base64')}?=`;
    const rfc2822 = [
      `To: ${rawTo}`,
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      rawBody,
    ].join('\r\n');

    const rawBase64Url = Buffer.from(rfc2822, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const sendResp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: rawBase64Url }),
    });

    const sendData = (await sendResp.json()) as {
      id?: string;
      threadId?: string;
      error?: { message?: string };
    };

    if (!sendResp.ok) {
      res.status(sendResp.status).json({
        error: sendData.error?.message || 'Gmail rechazó el envío del correo.',
      });
      return;
    }

    res.json({ ok: true, id: sendData.id, threadId: sendData.threadId });
  } catch (err) {
    console.error('[CHEPE AI /api/gmail/send]', err);
    res.status(500).json({ error: 'Error al enviar el correo mediante Gmail.' });
  }
});

app.post('/api/gmail/summarize', async (req, res) => {
  try {
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const from = typeof req.body?.from === 'string' ? req.body.from.trim() : '';
    const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 12000) : '';

    if (!body && !subject) {
      res.status(400).json({ error: 'No hay contenido de correo para resumir.' });
      return;
    }

    const ai = getGeminiClient();
    const prompt = `Resume este correo electrónico de forma clara en español (puntos clave, acciones solicitadas o fechas límite) y sugiere una respuesta breve y cordial:\n\nDe: ${from}\nAsunto: ${subject}\n\nContenido:\n${body}`;

    const runSummary = (modelName: string) =>
      withGeminiRetry(
        () =>
          ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              systemInstruction: buildSystemInstruction(getActiveMemories()),
              thinkingConfig: { thinkingLevel: mapThinkingDepth('low', modelName) },
            },
          }),
        1
      );

    let response;
    try {
      response = await runSummary(MODEL_TEXT);
    } catch (err) {
      if (isTransientGeminiError(err) || isNotFoundError(err)) {
        response = await runSummary(MODEL_TEXT_FALLBACK);
      } else {
        throw err;
      }
    }

    res.json({ summary: (response.text ?? '').trim() });
  } catch (err) {
    console.error('[CHEPE AI /api/gmail/summarize]', err);
    const apiErr = extractApiErrorMessage(err);
    res.status(apiErr.status).json({ error: apiErr.message });
  }
});

// ========================
// CHEPE AI Own Models & REST API (/api/v1/*)
// ========================
app.use(['/api/v1/chat/completions', '/api/v1/models'], (req, res, next) => {
  const isCompletions = req.baseUrl === '/api/v1/chat/completions' && req.path === '/';
  const isModelsList =
    req.baseUrl === '/api/v1/models' &&
    req.path === '/' &&
    (req.method === 'GET' || req.method === 'OPTIONS');
  if (isCompletions || isModelsList) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Chepe-Playground');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

function safeTokenEquals(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function isSameOriginPlaygroundRequest(req: express.Request): boolean {
  if (req.headers['x-chepe-playground'] !== '1') return false;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  if (!host) return false;
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  if (referer) {
    try {
      return new URL(referer).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

app.get('/api/v1/models', (_req, res) => {
  const models = getAllChepeModels();
  const config = getChepeApiConfig();
  res.json({
    object: 'list',
    data: models.map((m) => ({
      id: m.id,
      object: 'model',
      owned_by: 'chepe-ai',
      name: m.name,
      tagline: m.tagline,
      description: m.description,
      reasoningDepth: m.reasoningDepth,
      defaultWebSearch: m.defaultWebSearch,
      capabilities: m.capabilities,
      systemPromptAddon: m.systemPromptAddon || '',
      isCustom: Boolean(m.isCustom),
    })),
    config,
    hasExternalApiKey: Boolean(process.env.CHEPE_API_KEY?.trim()),
  });
});

app.get('/api/v1/models/config', (_req, res) => {
  res.json({
    config: getChepeApiConfig(),
    models: getAllChepeModels(),
    hasExternalApiKey: Boolean(process.env.CHEPE_API_KEY?.trim()),
  });
});

app.post('/api/v1/models/config', (req, res) => {
  const { defaultModelId, apiEnabled } = req.body ?? {};
  const config = updateChepeApiConfig({
    ...(typeof defaultModelId === 'string' ? { defaultModelId } : {}),
    ...(typeof apiEnabled === 'boolean' ? { apiEnabled } : {}),
  });
  res.json({ ok: true, config });
});

app.post('/api/v1/models/custom', (req, res) => {
  try {
    const {
      id,
      name,
      tagline,
      description,
      reasoningDepth,
      defaultWebSearch,
      systemPromptAddon,
    } = req.body ?? {};

    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'El nombre del modelo personalizado es obligatorio.' });
      return;
    }

    const model = createCustomChepeModel({
      id: typeof id === 'string' ? id : undefined,
      name,
      tagline: typeof tagline === 'string' ? tagline : undefined,
      description: typeof description === 'string' ? description : undefined,
      reasoningDepth,
      defaultWebSearch: Boolean(defaultWebSearch),
      systemPromptAddon: typeof systemPromptAddon === 'string' ? systemPromptAddon : undefined,
    });
    res.json({ ok: true, model });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'No se pudo guardar el modelo personalizado.',
    });
  }
});

app.delete('/api/v1/models/custom/:id', (req, res) => {
  const deleted = deleteCustomChepeModel(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Modelo personalizado no encontrado.' });
    return;
  }
  res.json({ ok: true, config: getChepeApiConfig() });
});

app.post('/api/v1/chat/completions', async (req, res) => {
  try {
    const apiConfig = getChepeApiConfig();
    if (!apiConfig.apiEnabled) {
      res.status(403).json({
        error: {
          message: 'La API pública de Chepe AI está pausada en Configuración de Modelos y API.',
          type: 'api_disabled',
        },
      });
      return;
    }

    const configuredKey = process.env.CHEPE_API_KEY?.trim() || '';
    const bearer = extractBearerToken(req);
    const playgroundAuthorized = isSameOriginPlaygroundRequest(req);

    if (!playgroundAuthorized) {
      if (!configuredKey) {
        res.status(401).json({
          error: {
            message:
              'Para llamadas externas a /api/v1/chat/completions configura CHEPE_API_KEY en Settings > Secrets y envía Authorization: Bearer <CHEPE_API_KEY>.',
            type: 'authentication_error',
          },
        });
        return;
      }
      if (!bearer || !safeTokenEquals(bearer, configuredKey)) {
        res.status(401).json({
          error: {
            message: 'Token Bearer inválido para la API de Chepe AI.',
            type: 'authentication_error',
          },
        });
        return;
      }
    }

    const {
      model,
      messages,
      prompt,
      web_search,
      language = 'es',
    }: {
      model?: string;
      messages?: Array<{ role?: string; content?: string }>;
      prompt?: string;
      web_search?: boolean;
      language?: 'es' | 'en' | 'bilingual';
    } = req.body ?? {};

    const { chepeModel, upstreamModel, fallbackModel } = resolveChepeModel(model);

    let systemExtra = '';
    const formattedContents: Content[] = [];
    if (Array.isArray(messages) && messages.length > 0) {
      for (const m of messages) {
        const content = typeof m.content === 'string' ? m.content.trim() : '';
        if (!content) continue;
        if (m.role === 'system') {
          systemExtra += `${content}\n`;
        } else {
          formattedContents.push({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: content }],
          });
        }
      }
    } else if (typeof prompt === 'string' && prompt.trim()) {
      formattedContents.push({ role: 'user', parts: [{ text: prompt.trim() }] });
    }

    if (formattedContents.length === 0) {
      res.status(400).json({
        error: {
          message: 'Envía un arreglo "messages" o un campo "prompt" válido.',
          type: 'invalid_request_error',
        },
      });
      return;
    }

    const ai = getGeminiClient();
    const useWebSearch = typeof web_search === 'boolean' ? web_search : chepeModel.defaultWebSearch;
    const validLanguage =
      language === 'en' ? 'en' : language === 'bilingual' ? 'bilingual' : 'es';

    const combinedAddon = [chepeModel.systemPromptAddon, systemExtra.trim()]
      .filter(Boolean)
      .join('\n\n');

    const runWithModel = (targetModel: string, searchFlag: boolean, retries: number) =>
      withGeminiRetry(
        () =>
          ai.models.generateContent({
            model: targetModel,
            contents: formattedContents,
            config: {
              systemInstruction: buildSystemInstruction(getActiveMemories(), {
                enableWebSearch: searchFlag,
                enableTools: false,
                language: validLanguage,
                modelName: chepeModel.name,
                modelAddon: combinedAddon || undefined,
              }),
              thinkingConfig: {
                thinkingLevel: mapThinkingDepth(chepeModel.reasoningDepth, targetModel),
              },
              ...(searchFlag ? { tools: [{ googleSearch: {} }] } : {}),
            },
          }),
        retries
      );

    let response;
    const attempts: Array<{ m: string; ws: boolean; r: number }> = [
      { m: upstreamModel, ws: useWebSearch, r: 1 },
      ...(useWebSearch ? [{ m: upstreamModel, ws: false, r: 1 }] : []),
      { m: fallbackModel, ws: false, r: 2 },
      ...(fallbackModel !== MODEL_TEXT_FALLBACK
        ? [{ m: MODEL_TEXT_FALLBACK, ws: false, r: 2 }]
        : []),
    ];

    let lastErr: unknown;
    for (let i = 0; i < attempts.length; i++) {
      const a = attempts[i];
      try {
        response = await runWithModel(a.m, a.ws, a.r);
        break;
      } catch (err) {
        lastErr = err;
        if (i < attempts.length - 1 && (isTransientGeminiError(err) || a.ws)) {
          continue;
        }
        throw err;
      }
    }
    if (!response) throw lastErr;

    const replyText = (response.text ?? '').trim();
    const promptTokens = formattedContents.reduce(
      (sum, c) => sum + Math.ceil((c.parts?.[0]?.text?.length ?? 0) / 4),
      0
    );
    const completionTokens = Math.ceil(replyText.length / 4);

    res.json({
      id: `chepe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: chepeModel.id,
      model_name: chepeModel.name,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: replyText,
          },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
      },
    });
  } catch (err) {
    console.error('[CHEPE AI /api/v1/chat/completions]', err);
    const apiErr = extractApiErrorMessage(err);
    res.status(apiErr.status).json({
      error: {
        message: apiErr.message,
        type: 'server_error',
      },
    });
  }
});

// ========================
// Start Vite / Static SPA + Live Voice WebSocket
// ========================
function attachLiveVoiceWebSocket(httpServer: http.Server) {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws/live',
    perMessageDeflate: false,
  });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/ws/live', 'http://localhost');
    const requestedVoice = reqUrl.searchParams.get('voice') || 'Kore';
    const langParam = reqUrl.searchParams.get('lang') || 'es';
    const validVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
    const voiceName = validVoices.includes(requestedVoice) ? requestedVoice : 'Kore';
    const language =
      langParam === 'en' ? 'en' : langParam === 'bilingual' ? 'bilingual' : 'es';

    let session: Awaited<ReturnType<ReturnType<typeof getGeminiClient>['live']['connect']>> | null = null;
    let isClosed = false;
    let readySent = false;
    const pendingClientFrames: Array<{ type?: string; audio?: string; text?: string }> = [];

    const safeSend = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const forwardClientFrame = (
      activeSession: NonNullable<typeof session>,
      parsed: { type?: string; audio?: string; text?: string }
    ) => {
      if (parsed.type === 'audio' && parsed.audio) {
        activeSession.sendRealtimeInput({
          audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (parsed.type === 'text' && parsed.text) {
        activeSession.sendRealtimeInput({ text: parsed.text });
      }
    };

    clientWs.on('message', (raw) => {
      if (isClosed) return;
      try {
        const parsed = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
        };
        if (!session) {
          if (pendingClientFrames.length < 24) {
            pendingClientFrames.push(parsed);
          }
          return;
        }
        forwardClientFrame(session, parsed);
      } catch {
        // ignore malformed frames
      }
    });

    const pingTimer = setInterval(() => {
      if (!isClosed && clientWs.readyState === clientWs.OPEN) {
        try {
          clientWs.ping();
        } catch {
          // ignore
        }
      }
    }, 20000);

    clientWs.on('close', () => {
      isClosed = true;
      clearInterval(pingTimer);
      try {
        session?.close();
      } catch {
        // ignore
      }
    });

    try {
      const activeMemories = getActiveMemories();
      const liveInstruction = `${buildSystemInstruction(activeMemories, {
        enableWebSearch: false,
        enableTools: false,
        language,
      })}\n\nMODO DE VOZ EN VIVO:
- Estás en una conversación de voz en tiempo real con el usuario.
- Responde de forma natural, cercana, clara y concisa (ideal para ser escuchada, evitando listas largas o markdown complejo).`;

      const connectWithVersion = (apiVersion?: string) =>
        new Promise<Awaited<ReturnType<ReturnType<typeof getGeminiClient>['live']['connect']>>>(
          (resolve, reject) => {
            let attemptActive = true;
            let opened = false;
            const ai = getGeminiClient(apiVersion);

            const connectTimer = setTimeout(() => {
              if (!opened) {
                attemptActive = false;
                reject(new Error('Tiempo de espera agotado al conectar con el canal de voz.'));
              }
            }, 6000);

            ai.live
              .connect({
                model: MODEL_LIVE,
                config: {
                  responseModalities: [Modality.AUDIO],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName },
                    },
                  },
                  inputAudioTranscription: {},
                  outputAudioTranscription: {},
                  systemInstruction: liveInstruction,
                },
                callbacks: {
                  onopen: () => {
                    opened = true;
                    clearTimeout(connectTimer);
                  },
                  onmessage: (message: LiveServerMessage) => {
                    if (!attemptActive || isClosed) return;
                    const content = message.serverContent;
                    if (content?.inputTranscription?.text) {
                      safeSend({ type: 'input_transcript', text: content.inputTranscription.text });
                    }
                    if (content?.outputTranscription?.text) {
                      safeSend({
                        type: 'output_transcript',
                        text: content.outputTranscription.text,
                      });
                    }
                    for (const part of content?.modelTurn?.parts ?? []) {
                      if (part.inlineData?.data) {
                        safeSend({ type: 'audio', data: part.inlineData.data });
                      }
                    }
                    if (content?.interrupted) {
                      safeSend({ type: 'interrupted' });
                    }
                    if (content?.turnComplete) {
                      safeSend({ type: 'turn_complete' });
                    }
                  },
                  onerror: (ev: { message?: string }) => {
                    clearTimeout(connectTimer);
                    if (!attemptActive) return;
                    if (!opened) {
                      attemptActive = false;
                      reject(new Error(ev?.message || 'Error al abrir la sesión de voz.'));
                      return;
                    }
                    safeSend({
                      type: 'error',
                      message: ev?.message || 'Error en la sesión de voz en tiempo real.',
                    });
                  },
                  onclose: () => {
                    clearTimeout(connectTimer);
                    if (!attemptActive) return;
                    if (!opened) {
                      attemptActive = false;
                      reject(new Error('El canal de voz se cerró antes de completarse.'));
                      return;
                    }
                    if (!isClosed) {
                      safeSend({ type: 'closed' });
                    }
                  },
                },
              })
              .then((sess) => {
                clearTimeout(connectTimer);
                if (!attemptActive || isClosed) {
                  try {
                    sess.close();
                  } catch {
                    // ignore
                  }
                  return;
                }
                resolve(sess);
              })
              .catch((err) => {
                clearTimeout(connectTimer);
                if (attemptActive) {
                  attemptActive = false;
                  reject(err);
                }
              });
          }
        );

      try {
        session = await connectWithVersion('v1alpha');
      } catch {
        session = await connectWithVersion(undefined);
      }

      if (isClosed) {
        try {
          session.close();
        } catch {
          // ignore
        }
        return;
      }

      while (pendingClientFrames.length > 0) {
        const queued = pendingClientFrames.shift();
        if (queued) forwardClientFrame(session, queued);
      }

      if (!readySent) {
        readySent = true;
        safeSend({ type: 'ready', model: MODEL_LIVE, voiceName });
      }
    } catch (err) {
      console.error('[CHEPE AI /ws/live]', err);
      const apiErr = extractApiErrorMessage(err);
      safeSend({ type: 'error', message: apiErr.message });
      clientWs.close();
      clearInterval(pingTimer);
      return;
    }
  });
}

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachLiveVoiceWebSocket(httpServer);

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`CHEPE AI server listening on http://0.0.0.0:${port}`);
  });
}

export default app;

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start CHEPE AI server:', err);
    process.exit(1);
  });
}
