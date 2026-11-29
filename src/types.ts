export type ThinkingDepth = 'low' | 'high' | 'xhigh';

export type WorkspaceSection =
  | 'home'
  | 'chat'
  | 'tools'
  | 'models'
  | 'images'
  | 'history'
  | 'settings'
  | 'about';

export type AppLanguage = 'es' | 'en' | 'bilingual';

export type StudioKind = 'web' | 'code' | 'document' | 'story' | 'video_script' | 'vector';

export interface ChepeModelDefinition {
  id: string;
  name: string;
  tagline: string;
  description: string;
  reasoningDepth: ThinkingDepth;
  defaultWebSearch: boolean;
  capabilities: string[];
  systemPromptAddon?: string;
  isCustom?: boolean;
  createdAt?: string;
}

export interface ChepeApiConfig {
  defaultModelId: string;
  apiEnabled: boolean;
}

export interface AttachmentPayload {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  base64Data: string;
  previewUrl?: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ToolExecutionLog {
  name: string;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
}

export interface MemoryProposal {
  id: string;
  category: 'preferencia' | 'identidad' | 'proyecto' | 'instruccion';
  content: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface WorkspaceArtifact {
  id: string;
  title: string;
  kind: 'html' | 'code' | 'svg' | 'document';
  language: string;
  content: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  attachments?: Array<{
    id: string;
    name: string;
    mimeType: string;
    size: number;
    previewUrl?: string;
  }>;
  sources?: GroundingSource[];
  toolLogs?: ToolExecutionLog[];
  memoryProposals?: MemoryProposal[];
  artifact?: WorkspaceArtifact;
  thinkingDepth?: ThinkingDepth;
  usedWebSearch?: boolean;
  modelId?: string;
}

export interface ConversationThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface MemoryItem {
  id: string;
  category: 'preferencia' | 'identidad' | 'proyecto' | 'instruccion';
  content: string;
  active: boolean;
  authorizedAt: string;
  source: 'chat_authorized' | 'manual';
}

export interface CalculatorHistoryEntry {
  id: string;
  expression: string;
  result: string;
  timestamp: string;
}
