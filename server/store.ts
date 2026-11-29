import fs from 'fs';
import path from 'path';
import type {
  CalculatorHistoryEntry,
  ChatMessage,
  ChepeApiConfig,
  ChepeModelDefinition,
  ConversationThread,
  MemoryItem,
} from '../src/types.ts';

interface ChepeStoreData {
  memories: MemoryItem[];
  conversations: ConversationThread[];
  calculatorHistory: CalculatorHistoryEntry[];
  customModels: ChepeModelDefinition[];
  apiConfig: ChepeApiConfig;
}

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', '.chepe-data')
  : path.resolve(process.cwd(), '.chepe-data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const DEFAULT_API_CONFIG: ChepeApiConfig = {
  defaultModelId: 'chepe-1',
  apiEnabled: true,
};

const DEFAULT_STORE: ChepeStoreData = {
  memories: [],
  conversations: [],
  calculatorHistory: [],
  customModels: [],
  apiConfig: DEFAULT_API_CONFIG,
};

let inMemoryFallbackStore: ChepeStoreData | null = null;

function ensureStoreFile(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2), 'utf8');
  }
}

export function readStore(): ChepeStoreData {
  try {
    ensureStoreFile();
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ChepeStoreData>;
    const normalized: ChepeStoreData = {
      memories: Array.isArray(parsed.memories) ? parsed.memories : [],
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      calculatorHistory: Array.isArray(parsed.calculatorHistory) ? parsed.calculatorHistory : [],
      customModels: Array.isArray(parsed.customModels) ? parsed.customModels : [],
      apiConfig: {
        defaultModelId:
          typeof parsed.apiConfig?.defaultModelId === 'string' &&
          parsed.apiConfig.defaultModelId.trim()
            ? parsed.apiConfig.defaultModelId.trim()
            : DEFAULT_API_CONFIG.defaultModelId,
        apiEnabled:
          typeof parsed.apiConfig?.apiEnabled === 'boolean'
            ? parsed.apiConfig.apiEnabled
            : DEFAULT_API_CONFIG.apiEnabled,
      },
    };
    inMemoryFallbackStore = normalized;
    return normalized;
  } catch {
    if (inMemoryFallbackStore) {
      return inMemoryFallbackStore;
    }
    inMemoryFallbackStore = {
      memories: [],
      conversations: [],
      calculatorHistory: [],
      customModels: [],
      apiConfig: { ...DEFAULT_API_CONFIG },
    };
    return inMemoryFallbackStore;
  }
}

export function writeStore(data: ChepeStoreData): void {
  inMemoryFallbackStore = data;
  try {
    ensureStoreFile();
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Keep inMemoryFallbackStore when running on a strictly read-only filesystem
  }
}

export function getActiveMemories(): MemoryItem[] {
  const store = readStore();
  return store.memories.filter((m) => m.active);
}

export function addAuthorizedMemory(input: {
  category: MemoryItem['category'];
  content: string;
  source: MemoryItem['source'];
}): MemoryItem {
  const store = readStore();
  const newItem: MemoryItem = {
    id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    category: input.category,
    content: input.content.trim(),
    active: true,
    authorizedAt: new Date().toISOString(),
    source: input.source,
  };
  store.memories.unshift(newItem);
  writeStore(store);
  return newItem;
}

export function updateMemory(
  id: string,
  patch: Partial<Pick<MemoryItem, 'active' | 'content' | 'category'>>
): MemoryItem | null {
  const store = readStore();
  const item = store.memories.find((m) => m.id === id);
  if (!item) return null;
  if (typeof patch.active === 'boolean') item.active = patch.active;
  if (typeof patch.content === 'string' && patch.content.trim()) {
    item.content = patch.content.trim();
  }
  if (patch.category) item.category = patch.category;
  writeStore(store);
  return item;
}

export function deleteMemory(id: string): boolean {
  const store = readStore();
  const prevLen = store.memories.length;
  store.memories = store.memories.filter((m) => m.id !== id);
  writeStore(store);
  return store.memories.length < prevLen;
}

export function clearAllMemories(): void {
  const store = readStore();
  store.memories = [];
  writeStore(store);
}

export function getOrCreateConversation(conversationId?: string, firstTitle?: string): ConversationThread {
  const store = readStore();
  if (conversationId) {
    const existing = store.conversations.find((c) => c.id === conversationId);
    if (existing) return existing;
  }
  const now = new Date().toISOString();
  const created: ConversationThread = {
    id: conversationId || `conv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: firstTitle ? firstTitle.slice(0, 60) : 'Nueva conversación',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
  store.conversations.unshift(created);
  writeStore(store);
  return created;
}

export function appendMessagesToConversation(
  conversationId: string,
  newMessages: ChatMessage[],
  titleFallback?: string
): ConversationThread {
  const store = readStore();
  let conv = store.conversations.find((c) => c.id === conversationId);
  const now = new Date().toISOString();
  if (!conv) {
    conv = {
      id: conversationId,
      title: titleFallback ? titleFallback.slice(0, 60) : 'Nueva conversación',
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    store.conversations.unshift(conv);
  }
  if (conv.messages.length === 0 && titleFallback) {
    conv.title = titleFallback.trim().slice(0, 56) || 'Nueva conversación';
  }
  conv.messages.push(...newMessages);
  conv.updatedAt = now;
  store.conversations = [conv, ...store.conversations.filter((c) => c.id !== conv!.id)];
  writeStore(store);
  return conv;
}

export function updateProposalStatusInConversation(
  conversationId: string,
  messageId: string,
  proposalId: string,
  status: 'approved' | 'rejected'
): { updated: boolean; proposalContent?: string; proposalCategory?: MemoryItem['category'] } {
  const store = readStore();
  const conv = store.conversations.find((c) => c.id === conversationId);
  if (!conv) return { updated: false };
  const msg = conv.messages.find((m) => m.id === messageId);
  if (!msg?.memoryProposals) return { updated: false };
  const proposal = msg.memoryProposals.find((p) => p.id === proposalId);
  if (!proposal) return { updated: false };
  proposal.status = status;
  writeStore(store);
  return {
    updated: true,
    proposalContent: proposal.content,
    proposalCategory: proposal.category,
  };
}
