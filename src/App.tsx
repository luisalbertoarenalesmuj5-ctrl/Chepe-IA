import { useCallback, useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AudioLines,
  Cpu,
  Globe,
  History,
  Home,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Mail,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  Settings,
  Snowflake,
  Sun,
  User,
  X,
} from 'lucide-react';
import { AboutView } from './components/AboutView';
import { ArtifactDrawer } from './components/ArtifactDrawer';
import { ChatWorkspace } from './components/ChatWorkspace';
import { CreativeStudio } from './components/CreativeStudio';
import { FestiveSnowfall } from './components/FestiveSnowfall';
import { HistoryView } from './components/HistoryView';
import { HomeHub } from './components/HomeHub';
import { LiveVoiceModal } from './components/LiveVoiceModal';
import { MemoryManager } from './components/MemoryManager';
import { ModelApiHub } from './components/ModelApiHub';
import { RobotMascot } from './components/RobotMascot';
import { ToolsHub, type ToolTab } from './components/ToolsHub';
import { googleSignIn, initAuth, logout } from './services/googleAuth';
import type {
  AppLanguage,
  AttachmentPayload,
  ChepeApiConfig,
  ChepeModelDefinition,
  ConversationThread,
  MemoryItem,
  WorkspaceArtifact,
  WorkspaceSection,
} from './types';

const NAV_ITEMS: Array<{
  id: WorkspaceSection;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'models', label: 'Modelos y API', icon: Cpu },
  { id: 'tools', label: 'Herramientas', icon: LayoutGrid },
  { id: 'images', label: 'Imágenes', icon: ImageIcon },
  { id: 'history', label: 'Historial', icon: History },
  { id: 'settings', label: 'Configuración', icon: Settings },
  { id: 'about', label: 'Acerca de', icon: Info },
];

const BUILTIN_MODELS_FALLBACK: ChepeModelDefinition[] = [
  {
    id: 'chepe-1',
    name: 'Chepe-1',
    tagline: 'Modelo principal equilibrado',
    description:
      'Modelo estándar oficial de Chepe AI para conversación general, programación, cálculo exacto y búsqueda web.',
    reasoningDepth: 'high',
    defaultWebSearch: false,
    capabilities: ['Texto', 'Código', 'Web', 'Matemáticas', 'Archivos'],
    systemPromptAddon: '',
    isCustom: false,
  },
  {
    id: 'chepe-1-pro',
    name: 'Chepe-1 Pro',
    tagline: 'Razonamiento profundo y arquitectura',
    description:
      'Optimizado para problemas complejos, ingeniería de software, análisis estratégico y matemáticas avanzadas.',
    reasoningDepth: 'xhigh',
    defaultWebSearch: false,
    capabilities: ['Razonamiento profundo', 'Arquitectura', 'STEM', 'Código avanzado'],
    systemPromptAddon: '',
    isCustom: false,
  },
  {
    id: 'chepe-1-flash',
    name: 'Chepe-1 Rápido',
    tagline: 'Baja latencia y respuestas ágiles',
    description:
      'Diseñado para respuestas inmediatas, resúmenes ejecutivos y chat ágil.',
    reasoningDepth: 'low',
    defaultWebSearch: false,
    capabilities: ['Alta velocidad', 'Resúmenes', 'Redacción', 'Chat ágil'],
    systemPromptAddon: '',
    isCustom: false,
  },
  {
    id: 'chepe-1-vision',
    name: 'Chepe-1 Visión',
    tagline: 'Especialista multimodal y OCR',
    description:
      'Enfocado en interpretar capturas de pantalla, fotografías, documentos PDF y diagramas técnicos.',
    reasoningDepth: 'high',
    defaultWebSearch: false,
    capabilities: ['Imágenes', 'OCR', 'PDF', 'Análisis visual'],
    systemPromptAddon: '',
    isCustom: false,
  },
];

export default function App() {
  const [section, setSection] = useState<WorkspaceSection>('home');
  const [toolsInitialTab, setToolsInitialTab] = useState<ToolTab>('calculator');
  const [language, setLanguage] = useState<AppLanguage>('es');
  const [conversations, setConversations] = useState<ConversationThread[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [drawerArtifact, setDrawerArtifact] = useState<WorkspaceArtifact | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<{
    text: string;
    attachments: AttachmentPayload[];
  } | null>(null);
  const [liveVoiceOpen, setLiveVoiceOpen] = useState(false);

  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [chepeModels, setChepeModels] = useState<ChepeModelDefinition[]>(BUILTIN_MODELS_FALLBACK);
  const [chepeApiConfig, setChepeApiConfig] = useState<ChepeApiConfig>({
    defaultModelId: 'chepe-1',
    apiEnabled: true,
  });
  const [hasExternalApiKey, setHasExternalApiKey] = useState(false);
  const [selectedModelId, setSelectedModelId] = useState('chepe-1');

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('chepe_theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  const [festiveMode, setFestiveMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('chepe_festive');
      return saved ? saved === 'true' : true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('chepe_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.classList.toggle('festive', festiveMode);
    try {
      localStorage.setItem('chepe_festive', festiveMode ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, [festiveMode]);

  const refreshChepeModels = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/models');
      if (!res.ok) return;
      const data = (await res.json()) as {
        data?: ChepeModelDefinition[];
        config?: ChepeApiConfig;
        hasExternalApiKey?: boolean;
      };
      if (Array.isArray(data.data)) {
        setChepeModels(data.data);
      }
      if (data.config) {
        setChepeApiConfig(data.config);
        setSelectedModelId((prev) =>
          data.data?.some((m) => m.id === prev) ? prev : data.config!.defaultModelId
        );
      }
      if (typeof data.hasExternalApiKey === 'boolean') {
        setHasExternalApiKey(data.hasExternalApiKey);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [convRes, memRes] = await Promise.all([
          fetch('/api/conversations'),
          fetch('/api/memory'),
        ]);
        if (convRes.ok) {
          const convData = (await convRes.json()) as {
            conversations?: ConversationThread[];
          };
          const list = convData.conversations ?? [];
          setConversations(list);
          if (list.length > 0) setActiveConvId(list[0].id);
        }
        if (memRes.ok) {
          const memData = (await memRes.json()) as { memories?: MemoryItem[] };
          setMemories(memData.memories ?? []);
        }
      } catch {
        // ignore
      }
    })();
    void refreshChepeModels();
  }, [refreshChepeModels]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setAuthUser(user);
        setAccessToken(token);
      },
      () => {
        setAuthUser(null);
        setAccessToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const result = await googleSignIn();
      setAuthUser(result.user);
      setAccessToken(result.accessToken);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'No se pudo conectar la cuenta de correo.'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setAuthError(null);
    await logout();
    setAuthUser(null);
    setAccessToken(null);
  };

  const activeConversation =
    conversations.find((c) => c.id === activeConvId) ?? null;

  const handleNewConversation = async () => {
    try {
      const resp = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Nueva conversación' }),
      });
      const data = (await resp.json()) as { conversation?: ConversationThread };
      if (resp.ok && data.conversation) {
        setConversations((prev) => [data.conversation!, ...prev]);
        setActiveConvId(data.conversation.id);
        setSection('chat');
        setMobileMenuOpen(false);
      }
    } catch {
      setActiveConvId(null);
      setSection('chat');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    const resp = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
    if (resp.ok) {
      setConversations((prev) => {
        const next = prev.filter((c) => c.id !== id);
        if (activeConvId === id) {
          setActiveConvId(next[0]?.id ?? null);
        }
        return next;
      });
    }
  };

  const handleConversationUpdated = (updated: ConversationThread) => {
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      if (!exists) return [updated, ...prev];
      return [updated, ...prev.filter((c) => c.id !== updated.id)];
    });
    setActiveConvId(updated.id);
  };

  const handleNavigate = (target: WorkspaceSection, subTab?: string) => {
    if (target === 'tools' && subTab) {
      setToolsInitialTab(subTab as ToolTab);
    }
    setSection(target);
    setMobileMenuOpen(false);
  };

  const handleQuickSendFromHome = (text: string, attachments: AttachmentPayload[]) => {
    setActiveConvId(null);
    setPendingPrompt({ text, attachments });
    setSection('chat');
  };

  const sectionLabel =
    NAV_ITEMS.find((item) => item.id === section)?.label ?? 'Inicio';

  const SidebarContent = (
    <div
      className={`flex flex-col h-full w-[252px] border-r p-3 ${
        festiveMode
          ? 'border-slate-200 dark:border-emerald-400/20 bg-white/95 dark:bg-[#041614]/95'
          : 'border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#050E2A]/95'
      }`}
    >
      {/* Brand Lockup */}
      <div
        className={`relative flex flex-col items-center text-center pt-2 pb-4 border-b ${
          festiveMode
            ? 'border-slate-200 dark:border-emerald-400/20'
            : 'border-slate-200 dark:border-blue-400/20'
        }`}
      >
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden absolute right-1 top-1 p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
          aria-label="Cerrar navegación"
        >
          <X className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => handleNavigate('home')}
          className="flex flex-col items-center cursor-pointer focus:outline-none"
        >
          <RobotMascot size="sm" festive={festiveMode} />
          <div className="mt-1 font-display text-2xl font-bold tracking-tight leading-none">
            <span className="text-slate-900 dark:text-white">CHEPE</span>{' '}
            <span
              className={`bg-clip-text text-transparent bg-gradient-to-r ${
                festiveMode
                  ? 'from-emerald-700 to-amber-600 dark:from-emerald-300 dark:to-amber-300'
                  : 'from-blue-600 to-cyan-500 dark:from-sky-400 dark:to-cyan-300'
              }`}
            >
              AI
            </span>
          </div>
          <p className="mt-1.5 text-[11px] italic text-slate-500 dark:text-slate-300 leading-tight">
            Tu inteligencia artificial,
            <br />
            siempre contigo
          </p>
          <div
            className={`mt-2 h-0.5 w-24 rounded-full bg-gradient-to-r from-transparent to-transparent ${
              festiveMode ? 'via-amber-400' : 'via-cyan-400'
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => void handleNewConversation()}
          className={`mt-3 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
            festiveMode
              ? 'border-amber-500/35 bg-emerald-700/10 dark:bg-emerald-500/15 text-emerald-800 dark:text-amber-200 hover:bg-emerald-700/20'
              : 'border-blue-500/30 bg-blue-600/10 text-blue-700 dark:text-sky-300 hover:bg-blue-600/20'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nueva conversación</span>
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="mt-4 flex-1 space-y-1.5 overflow-y-auto" aria-label="Menú principal">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? festiveMode
                    ? 'bg-gradient-to-r from-emerald-700 via-emerald-600 to-teal-700 text-white shadow-md shadow-emerald-950/30 ring-1 ring-amber-300/30'
                    : 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-md shadow-blue-600/30'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setLiveVoiceOpen(true);
          }}
          className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium border transition-all whitespace-nowrap cursor-pointer mt-2 ${
            festiveMode
              ? 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20'
              : 'border-cyan-500/35 bg-cyan-500/10 text-blue-700 dark:text-cyan-300 hover:bg-cyan-500/20'
          }`}
        >
          <AudioLines className="w-4 h-4 shrink-0" />
          <span className="truncate">Chat de Voz</span>
        </button>
      </nav>

      {/* Bottom Email Account */}
      <div className="mt-3 pt-2 space-y-2">
        <button
          type="button"
          onClick={() => {
            if (!authUser || !accessToken) {
              void handleGoogleSignIn();
            } else {
              handleNavigate('tools', 'gmail');
            }
          }}
          disabled={isSigningIn}
          className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border transition-colors text-left cursor-pointer ${
            festiveMode
              ? 'border-slate-200 dark:border-emerald-400/25 bg-slate-50 dark:bg-[#06211D]/90 hover:border-amber-500/60'
              : 'border-slate-200 dark:border-blue-400/25 bg-slate-50 dark:bg-[#07143A]/90 hover:border-blue-400 dark:hover:border-cyan-400/60'
          }`}
        >
          {authUser?.photoURL ? (
            <img
              src={authUser.photoURL}
              alt={authUser.displayName || authUser.email || 'Usuario'}
              referrerPolicy="no-referrer"
              className="w-6 h-6 rounded-full shrink-0"
            />
          ) : (
            <Mail
              className={`w-5 h-5 shrink-0 ${
                festiveMode
                  ? 'text-emerald-700 dark:text-amber-300'
                  : 'text-blue-600 dark:text-sky-400'
              }`}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 leading-tight truncate">
              {isSigningIn
                ? 'Conectando...'
                : authUser
                  ? accessToken
                    ? 'Correo conectado'
                    : 'Autorizar Gmail'
                  : 'Conectar correo'}
            </div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white leading-tight truncate">
              {authUser?.email || 'Gmail / Google'}
            </div>
          </div>
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              authUser && accessToken
                ? 'bg-emerald-500'
                : authUser
                  ? 'bg-amber-500'
                  : 'bg-slate-400'
            }`}
          />
        </button>

        {authError && section !== 'settings' && (
          <p className="px-1 text-[11px] text-red-500 dark:text-red-400 leading-snug">
            {authError}
          </p>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`flex h-screen w-screen overflow-hidden text-slate-900 dark:text-slate-100 relative ${
        festiveMode ? 'bg-slate-50 dark:bg-[#031210]' : 'bg-slate-50 dark:bg-[#030A1E]'
      }`}
    >
      {/* Subtle atmospheric depth in dark mode */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 hidden dark:block"
        style={{
          background: festiveMode
            ? 'radial-gradient(circle at 24% 32%, rgba(16, 185, 129, 0.14), transparent 46%), radial-gradient(circle at 82% 18%, rgba(245, 158, 11, 0.12), transparent 42%), radial-gradient(circle at 60% 90%, rgba(190, 18, 60, 0.1), transparent 45%), linear-gradient(135deg, #02100E 0%, #051E19 55%, #031210 100%)'
            : 'radial-gradient(circle at 26% 35%, rgba(14, 165, 233, 0.14), transparent 46%), radial-gradient(circle at 82% 20%, rgba(37, 99, 235, 0.18), transparent 42%), linear-gradient(135deg, #03091E 0%, #06143A 55%, #030A20 100%)',
        }}
      />

      {/* Ambient Gentle Snowfall for Modo Navideño */}
      <FestiveSnowfall active={festiveMode} darkMode={darkMode} />

      {/* Desktop Sidebar */}
      <aside className="relative z-10 hidden lg:block shrink-0 h-full">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="relative z-10 h-full">{SidebarContent}</div>
          <div
            className="flex-1 bg-slate-950/55"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 h-full">
        {/* Top Header */}
        <header
          className={`flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 py-3 border-b backdrop-blur-md shrink-0 ${
            festiveMode
              ? 'border-slate-200/80 dark:border-emerald-400/20 bg-white/85 dark:bg-[#041614]/70'
              : 'border-slate-200/80 dark:border-blue-400/20 bg-white/85 dark:bg-[#050E2A]/60'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer shrink-0"
              aria-label="Abrir navegación"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">
              {sectionLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Modo Navideño Profesional Toggle */}
            <button
              type="button"
              onClick={() => setFestiveMode((f) => !f)}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                festiveMode
                  ? 'border-amber-500/45 bg-emerald-700/10 dark:bg-emerald-500/20 text-emerald-800 dark:text-amber-200 hover:bg-emerald-700/20'
                  : 'border-slate-300 dark:border-blue-400/35 bg-white dark:bg-[#091536] text-slate-600 dark:text-slate-300 hover:border-emerald-500/50'
              }`}
              aria-pressed={festiveMode}
              title={
                festiveMode
                  ? 'Desactivar modo navideño profesional'
                  : 'Activar modo navideño profesional'
              }
            >
              <Snowflake
                className={`w-3.5 h-3.5 shrink-0 ${
                  festiveMode ? 'text-emerald-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'
                }`}
              />
              <span className="hidden sm:inline">Navidad</span>
            </button>

            {/* Theme Switch */}
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border transition-colors cursor-pointer shrink-0 ${
                festiveMode
                  ? 'border-slate-300 dark:border-emerald-400/30 bg-slate-100 dark:bg-[#06211D]'
                  : 'border-slate-300 dark:border-blue-400/35 bg-slate-100 dark:bg-[#091536]'
              }`}
              aria-label="Cambiar entre modo claro y oscuro"
              title={darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            >
              <Sun
                className={`w-3.5 h-3.5 ${
                  !darkMode ? 'text-amber-500' : 'text-amber-400/70'
                }`}
              />
              <span
                className={`w-7 h-4 rounded-full relative transition-colors ${
                  darkMode
                    ? festiveMode
                      ? 'bg-emerald-600'
                      : 'bg-blue-600'
                    : 'bg-slate-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${
                    darkMode ? 'translate-x-3.5 left-0.5' : 'left-0.5 translate-x-0'
                  }`}
                />
              </span>
              <Moon
                className={`w-3.5 h-3.5 ${
                  darkMode
                    ? festiveMode
                      ? 'text-amber-200'
                      : 'text-sky-300'
                    : 'text-slate-500'
                }`}
              />
            </button>

            {/* Language Selector */}
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border text-xs font-medium text-slate-700 dark:text-slate-100 shrink-0 ${
                festiveMode
                  ? 'border-slate-300 dark:border-emerald-400/30 bg-white dark:bg-[#06211D]'
                  : 'border-slate-300 dark:border-blue-400/35 bg-white dark:bg-[#091536]'
              }`}
            >
              <Globe
                className={`w-3.5 h-3.5 shrink-0 ${
                  festiveMode ? 'text-emerald-700 dark:text-amber-300' : 'text-slate-500 dark:text-sky-400'
                }`}
              />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as AppLanguage)}
                aria-label="Idioma de respuesta"
                className="bg-transparent focus:outline-none cursor-pointer pr-0.5"
              >
                <option value="es" className="text-slate-900">
                  Español
                </option>
                <option value="en" className="text-slate-900">
                  English
                </option>
                <option value="bilingual" className="text-slate-900">
                  Bilingüe
                </option>
              </select>
            </div>

            {/* Profile / Connected Account shortcut */}
            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              className={`relative w-9 h-9 rounded-full border flex items-center justify-center text-slate-700 dark:text-slate-100 transition-colors cursor-pointer shrink-0 ${
                festiveMode
                  ? 'border-slate-300 dark:border-emerald-400/30 bg-white dark:bg-[#06211D] hover:border-amber-400'
                  : 'border-slate-300 dark:border-blue-400/35 bg-white dark:bg-[#091536] hover:border-blue-500 dark:hover:border-cyan-400'
              }`}
              title={
                authUser?.email
                  ? `Cuenta conectada: ${authUser.email}`
                  : 'Conectar cuenta de correo y configuración'
              }
              aria-label="Abrir cuenta y configuración"
            >
              {authUser?.photoURL ? (
                <img
                  src={authUser.photoURL}
                  alt={authUser.displayName || authUser.email || 'Usuario'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover rounded-full"
                />
              ) : (
                <User className="w-4 h-4" />
              )}
              {authUser && (
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#041614] ${
                    accessToken ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
              )}
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {section === 'home' && (
            <HomeHub
              festive={festiveMode}
              onNavigate={handleNavigate}
              onQuickSend={handleQuickSendFromHome}
              onOpenLiveVoice={() => setLiveVoiceOpen(true)}
            />
          )}
          {section === 'chat' && (
            <ChatWorkspace
              conversation={activeConversation}
              language={language}
              festive={festiveMode}
              models={chepeModels}
              selectedModelId={selectedModelId}
              onSelectModelId={setSelectedModelId}
              pendingPrompt={pendingPrompt}
              onClearPendingPrompt={() => setPendingPrompt(null)}
              onNewConversation={() => void handleNewConversation()}
              onConversationUpdated={handleConversationUpdated}
              onMemorySaved={(mem) => setMemories((prev) => [mem, ...prev])}
              onOpenArtifact={(art) => setDrawerArtifact(art)}
              onOpenLiveVoice={() => setLiveVoiceOpen(true)}
            />
          )}
          {section === 'models' && (
            <ModelApiHub
              models={chepeModels}
              config={chepeApiConfig}
              hasExternalApiKey={hasExternalApiKey}
              festive={festiveMode}
              onRefresh={refreshChepeModels}
              onSelectForChat={(modelId) => {
                setSelectedModelId(modelId);
                setSection('chat');
              }}
            />
          )}
          {section === 'tools' && (
            <ToolsHub
              initialTab={toolsInitialTab}
              user={authUser}
              accessToken={accessToken}
              isSigningIn={isSigningIn}
              onSignIn={handleGoogleSignIn}
            />
          )}
          {section === 'images' && <CreativeStudio initialKind="vector" />}
          {section === 'history' && (
            <HistoryView
              conversations={conversations}
              onSelectConversation={(id) => {
                setActiveConvId(id);
                setSection('chat');
              }}
              onNewConversation={() => void handleNewConversation()}
              onDeleteConversation={(id) => void handleDeleteConversation(id)}
            />
          )}
          {section === 'settings' && (
            <MemoryManager
              memories={memories}
              onMemoriesChange={setMemories}
              user={authUser}
              accessToken={accessToken}
              isSigningIn={isSigningIn}
              authError={authError}
              onSignIn={handleGoogleSignIn}
              onSignOut={handleGoogleSignOut}
              onOpenGmail={() => handleNavigate('tools', 'gmail')}
            />
          )}
          {section === 'about' && <AboutView festive={festiveMode} />}
        </main>
      </div>

      <ArtifactDrawer
        artifact={drawerArtifact}
        onClose={() => setDrawerArtifact(null)}
      />

      <LiveVoiceModal
        isOpen={liveVoiceOpen}
        language={language}
        festive={festiveMode}
        conversationId={activeConvId ?? undefined}
        onClose={() => setLiveVoiceOpen(false)}
        onSwitchToKeyboard={(updatedConv) => {
          if (updatedConv) {
            handleConversationUpdated(updatedConv);
          }
          setLiveVoiceOpen(false);
          setSection('chat');
        }}
        onOpenSettings={() => {
          setLiveVoiceOpen(false);
          setSection('settings');
        }}
      />
    </div>
  );
}
