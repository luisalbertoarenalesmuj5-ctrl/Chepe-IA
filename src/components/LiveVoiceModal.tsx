import React, { useEffect, useRef, useState } from 'react';
import {
  Crown,
  ExternalLink,
  Keyboard,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Settings,
  Snowflake,
  Square,
  X,
} from 'lucide-react';
import type { AppLanguage, ConversationThread } from '../types';
import { blobToBase64 } from '../utils/files';
import { RobotMascot } from './RobotMascot';

interface LiveVoiceModalProps {
  isOpen: boolean;
  language: AppLanguage;
  festive?: boolean;
  conversationId?: string;
  onClose: () => void;
  onSwitchToKeyboard: (updatedConv?: ConversationThread) => void;
  onOpenSettings: () => void;
}

type VoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
type SessionStatus =
  | 'connecting'
  | 'listening'
  | 'speaking'
  | 'processing'
  | 'paused'
  | 'error';
type TransportMode = 'live_ws' | 'http_fallback';

const BAR_COUNT = 26;

function resampleFloat32(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (!fromRate || fromRate === toRate || input.length === 0) {
    return input;
  }
  const ratio = fromRate / toRate;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    result[i] = s0 + (s1 - s0) * frac;
  }
  return result;
}

function float32ToBase64Pcm16(input: Float32Array): string {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < input.length; i++) {
    const clamped = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(len / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

async function createAudioContextSafe(preferredRate: number): Promise<AudioContext> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  let ctx: AudioContext;
  try {
    ctx = new AudioCtx({ sampleRate: preferredRate });
  } catch {
    ctx = new AudioCtx();
  }
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => undefined);
  }
  return ctx;
}

async function getMicrophoneStreamSafe(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Tu navegador o contexto actual no expone acceso al micrófono.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch {
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  }
}

export const LiveVoiceModal: React.FC<LiveVoiceModalProps> = ({
  isOpen,
  language,
  festive = false,
  conversationId,
  onClose,
  onSwitchToKeyboard,
  onOpenSettings,
}) => {
  const [status, setStatus] = useState<SessionStatus>('connecting');
  const [transportMode, setTransportMode] = useState<TransportMode>('live_ws');
  const [retryNonce, setRetryNonce] = useState(0);
  const [voiceName, setVoiceName] = useState<VoiceName>('Kore');
  const [showVoiceMenu, setShowVoiceMenu] = useState(false);
  const [liveCaption, setLiveCaption] = useState('Chepe AI te escucha');
  const [micReady, setMicReady] = useState(false);
  const [micBlockedReason, setMicBlockedReason] = useState<string | null>(null);
  const [quickTextInput, setQuickTextInput] = useState('');
  const [isFallbackRecording, setIsFallbackRecording] = useState(false);
  const [leftBars, setLeftBars] = useState<number[]>(() => Array(BAR_COUNT).fill(0.12));
  const [rightBars, setRightBars] = useState<number[]>(() => Array(BAR_COUNT).fill(0.12));

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isPausedRef = useRef<boolean>(false);
  const statusRef = useRef<SessionStatus>('connecting');
  const transportModeRef = useRef<TransportMode>('live_ws');
  const animFrameRef = useRef<number | null>(null);
  const fallbackRecorderRef = useRef<MediaRecorder | null>(null);
  const fallbackChunksRef = useRef<Blob[]>([]);
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeConvIdRef = useRef<string | undefined>(conversationId);
  const isMountedRef = useRef<boolean>(false);

  const turnsRef = useRef<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const currentUserTurnRef = useRef('');
  const currentModelTurnRef = useRef('');

  const isInsideIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  useEffect(() => {
    activeConvIdRef.current = conversationId;
  }, [conversationId]);

  const updateStatus = (next: SessionStatus) => {
    statusRef.current = next;
    setStatus(next);
  };

  const stopAllPlayback = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;

    if (fallbackAudioRef.current) {
      fallbackAudioRef.current.pause();
      fallbackAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const detachMicPipeline = () => {
    if (fallbackRecorderRef.current && fallbackRecorderRef.current.state !== 'inactive') {
      try {
        fallbackRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    fallbackRecorderRef.current = null;
    setIsFallbackRecording(false);

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }

    inputAnalyserRef.current = null;
    setMicReady(false);
  };

  const cleanupSession = () => {
    isMountedRef.current = false;
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    stopAllPlayback();
    detachMicPipeline();

    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    outputAnalyserRef.current = null;
  };

  const attachMicrophonePipeline = async (fromUserTap = false): Promise<boolean> => {
    try {
      const stream = await getMicrophoneStreamSafe();
      if (!isMountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      detachMicPipeline();
      streamRef.current = stream;

      const inputCtx = await createAudioContextSafe(16000);
      if (!isMountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        void inputCtx.close().catch(() => undefined);
        return false;
      }
      inputCtxRef.current = inputCtx;

      if (outputCtxRef.current && outputCtxRef.current.state === 'suspended') {
        void outputCtxRef.current.resume().catch(() => undefined);
      }

      const inputAnalyser = inputCtx.createAnalyser();
      inputAnalyser.fftSize = 64;
      inputAnalyserRef.current = inputAnalyser;

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(inputAnalyser);
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      processor.onaudioprocess = (e) => {
        const socket = wsRef.current;
        if (
          transportModeRef.current !== 'live_ws' ||
          !socket ||
          socket.readyState !== WebSocket.OPEN ||
          isPausedRef.current
        ) {
          return;
        }
        const rawChannel = e.inputBuffer.getChannelData(0);
        const resampled = resampleFloat32(rawChannel, inputCtx.sampleRate, 16000);
        const base64Audio = float32ToBase64Pcm16(resampled);
        socket.send(JSON.stringify({ type: 'audio', audio: base64Audio }));
      };

      setMicReady(true);
      setMicBlockedReason(null);
      if (fromUserTap) {
        setLiveCaption(
          transportModeRef.current === 'live_ws'
            ? 'Micrófono conectado. Chepe AI te escucha.'
            : 'Micrófono listo. Toca el botón central para hablar.'
        );
      }
      return true;
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isPolicyOrDenied =
        errName === 'NotAllowedError' ||
        errName === 'SecurityError' ||
        rawMsg.toLowerCase().includes('permission') ||
        rawMsg.toLowerCase().includes('notallowed') ||
        rawMsg.toLowerCase().includes('policy');

      setMicReady(false);
      if (isPolicyOrDenied && isInsideIframe) {
        setMicBlockedReason(
          'La vista previa integrada bloqueó el micrófono del sitio. Pulsa "Abrir en navegador" para usar el micrófono completo, o usa el cuadro inferior con dictado de teclado.'
        );
      } else if (isPolicyOrDenied) {
        setMicBlockedReason(
          'Permite el micrófono para este sitio en Chrome (ícono de candado/ajustes junto a la URL) y pulsa "Activar micrófono".'
        );
      } else {
        setMicBlockedReason(
          'No se detectó entrada de audio activa. Pulsa "Activar micrófono" o escribe abajo para escuchar respuesta por voz.'
        );
      }
      return false;
    }
  };

  const speakFallbackText = async (replyText: string) => {
    const clean = replyText
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[#>*_~|-]{2,}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200);

    if (!clean) {
      updateStatus('listening');
      return;
    }

    updateStatus('speaking');
    try {
      const ttsResp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean, voiceName }),
      });
      const ttsData = (await ttsResp.json()) as {
        audioBase64?: string;
        mimeType?: string;
      };
      if (ttsResp.ok && ttsData.audioBase64) {
        const audio = new Audio(
          `data:${ttsData.mimeType || 'audio/wav'};base64,${ttsData.audioBase64}`
        );
        fallbackAudioRef.current = audio;
        audio.onended = () => {
          fallbackAudioRef.current = null;
          updateStatus('listening');
          setLiveCaption('Toca el micrófono o envía un mensaje para hablar');
        };
        audio.onerror = () => {
          fallbackAudioRef.current = null;
          updateStatus('listening');
        };
        await audio.play();
        return;
      }
    } catch {
      // Fall through to Web Speech API
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = language === 'en' ? 'en-US' : 'es-GT';
      const voices = window.speechSynthesis.getVoices();
      const preferred = voices.find((v) =>
        v.lang.toLowerCase().startsWith(language === 'en' ? 'en' : 'es')
      );
      if (preferred) utterance.voice = preferred;
      utterance.onend = () => {
        updateStatus('listening');
        setLiveCaption('Toca el micrófono o envía un mensaje para hablar');
      };
      utterance.onerror = () => {
        updateStatus('listening');
      };
      window.speechSynthesis.speak(utterance);
    } else {
      updateStatus('listening');
    }
  };

  const askAndSpeakViaHttp = async (spokenText: string) => {
    updateStatus('processing');
    turnsRef.current.push({ role: 'user', text: spokenText });
    setLiveCaption(`Tú: "${spokenText}"`);
    try {
      const chatResp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: activeConvIdRef.current,
          message: spokenText,
          options: {
            modelId: 'chepe-1-flash',
            thinkingDepth: 'low',
            enableWebSearch: false,
            enableTools: false,
            language,
          },
        }),
      });
      const chatData = (await chatResp.json()) as {
        conversation?: ConversationThread;
        assistantMessage?: { text?: string };
        error?: string;
      };
      if (!chatResp.ok || !chatData.assistantMessage?.text) {
        throw new Error(chatData.error || 'No se obtuvo respuesta.');
      }
      if (chatData.conversation?.id) {
        activeConvIdRef.current = chatData.conversation.id;
      }

      const replyText = chatData.assistantMessage.text.trim();
      turnsRef.current.push({ role: 'assistant', text: replyText });
      setLiveCaption(replyText);
      await speakFallbackText(replyText);
    } catch (err) {
      setLiveCaption(
        err instanceof Error ? err.message : 'Error al responder. Intenta de nuevo.'
      );
      updateStatus('listening');
    }
  };

  const processFallbackAudioBlob = async (blob: Blob, mimeType: string) => {
    if (blob.size < 400) {
      updateStatus('listening');
      setLiveCaption('No detecté voz suficiente. Toca el micrófono para hablar.');
      return;
    }

    updateStatus('processing');
    setLiveCaption('Transcribiendo tu voz...');
    try {
      const audioBase64 = await blobToBase64(blob);
      const sttResp = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, mimeType }),
      });
      const sttData = (await sttResp.json()) as { text?: string; error?: string };
      if (!sttResp.ok || !sttData.text?.trim()) {
        throw new Error(sttData.error || 'No se pudo entender el audio. Intenta hablar más cerca.');
      }

      await askAndSpeakViaHttp(sttData.text.trim());
    } catch (err) {
      setLiveCaption(
        err instanceof Error ? err.message : 'Error al procesar audio. Toca para reintentar.'
      );
      updateStatus('listening');
    }
  };

  const toggleFallbackRecording = () => {
    const stream = streamRef.current;
    if (!stream) {
      void attachMicrophonePipeline(true);
      return;
    }

    if (isFallbackRecording && fallbackRecorderRef.current) {
      fallbackRecorderRef.current.stop();
      setIsFallbackRecording(false);
      return;
    }

    stopAllPlayback();

    const mimeType = MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    fallbackChunksRef.current = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) fallbackChunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      const actualMime = recorder.mimeType || mimeType || 'audio/webm';
      const blob = new Blob(fallbackChunksRef.current, { type: actualMime });
      void processFallbackAudioBlob(blob, actualMime);
    };

    fallbackRecorderRef.current = recorder;
    recorder.start();
    setIsFallbackRecording(true);
    updateStatus('listening');
    setLiveCaption('Grabando tu pregunta... toca de nuevo para enviar');
  };

  const handleSendQuickVoiceText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = quickTextInput.trim();
    if (!clean) return;
    setQuickTextInput('');
    if (outputCtxRef.current && outputCtxRef.current.state === 'suspended') {
      void outputCtxRef.current.resume().catch(() => undefined);
    }

    const socket = wsRef.current;
    if (transportModeRef.current === 'live_ws' && socket && socket.readyState === WebSocket.OPEN) {
      turnsRef.current.push({ role: 'user', text: clean });
      setLiveCaption(`Tú: "${clean}"`);
      socket.send(JSON.stringify({ type: 'text', text: clean }));
      return;
    }
    await askAndSpeakViaHttp(clean);
  };

  useEffect(() => {
    if (!isOpen) {
      cleanupSession();
      return;
    }

    isMountedRef.current = true;
    let cancelled = false;
    isPausedRef.current = false;
    turnsRef.current = [];
    currentUserTurnRef.current = '';
    currentModelTurnRef.current = '';
    transportModeRef.current = 'live_ws';
    setTransportMode('live_ws');
    setMicBlockedReason(null);
    setLiveCaption('Conectando canal de voz en tiempo real...');
    updateStatus('connecting');

    const activateHttpVoiceFallback = () => {
      if (cancelled || transportModeRef.current === 'http_fallback') return;
      transportModeRef.current = 'http_fallback';
      setTransportMode('http_fallback');
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      updateStatus('listening');
      setLiveCaption('Modo voz directo activo: toca el micrófono o escribe abajo para hablar');
    };

    const startLiveSession = async () => {
      const outputCtx = await createAudioContextSafe(24000);
      if (cancelled) {
        void outputCtx.close().catch(() => undefined);
        return;
      }
      outputCtxRef.current = outputCtx;

      const outputAnalyser = outputCtx.createAnalyser();
      outputAnalyser.fftSize = 64;
      outputAnalyser.connect(outputCtx.destination);
      outputAnalyserRef.current = outputAnalyser;

      const inData = new Uint8Array(32);
      const outData = new Uint8Array(outputAnalyser.frequencyBinCount);

      const tickVisualizer = () => {
        if (cancelled) return;
        const time = performance.now() * 0.004;

        if (inputAnalyserRef.current && !isPausedRef.current) {
          inputAnalyserRef.current.getByteFrequencyData(
            inData.subarray(0, inputAnalyserRef.current.frequencyBinCount)
          );
        } else {
          inData.fill(0);
        }

        if (
          outputAnalyserRef.current &&
          (activeSourcesRef.current.size > 0 || statusRef.current === 'speaking')
        ) {
          outputAnalyserRef.current.getByteFrequencyData(outData);
        } else {
          outData.fill(0);
        }

        const nextLeft: number[] = [];
        const nextRight: number[] = [];

        for (let i = 0; i < BAR_COUNT; i++) {
          const distFactor = Math.sin(((i + 1) / (BAR_COUNT + 1)) * Math.PI);
          const inBin = inData[i % inData.length] / 255;
          const outBin = outData[(BAR_COUNT - 1 - i) % outData.length] / 255;

          const idleWave = 0.08 + 0.05 * Math.sin(time + i * 0.35);
          const speakingWave =
            statusRef.current === 'speaking' && transportModeRef.current === 'http_fallback'
              ? 0.25 + 0.35 * Math.abs(Math.sin(time * 2.2 + i * 0.45))
              : 0;
          const lVal = Math.min(1, Math.max(0.06, (idleWave + inBin * 0.95) * distFactor));
          const rVal = Math.min(
            1,
            Math.max(0.06, (idleWave + speakingWave + outBin * 0.95) * distFactor)
          );
          nextLeft.push(lVal);
          nextRight.push(rVal);
        }

        setLeftBars(nextLeft);
        setRightBars(nextRight);
        animFrameRef.current = requestAnimationFrame(tickVisualizer);
      };
      animFrameRef.current = requestAnimationFrame(tickVisualizer);

      // Connect Live WebSocket and Microphone independently so mic restrictions never kill the voice channel
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/live?voice=${encodeURIComponent(
        voiceName
      )}&lang=${encodeURIComponent(language)}`;

      const connectLiveWebSocket = (attempt: number) => {
        if (cancelled || transportModeRef.current !== 'live_ws') return;
        let gotReady = false;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        const handshakeTimeout = window.setTimeout(() => {
          if (cancelled || gotReady || transportModeRef.current !== 'live_ws') return;
          try {
            ws.close();
          } catch {
            // ignore
          }
          if (attempt < 1) {
            connectLiveWebSocket(attempt + 1);
          } else {
            activateHttpVoiceFallback();
          }
        }, 4800);

        ws.onmessage = (event) => {
          if (cancelled || transportModeRef.current !== 'live_ws') return;
          try {
            const msg = JSON.parse(String(event.data)) as {
              type: string;
              data?: string;
              text?: string;
              message?: string;
            };

            if (msg.type === 'ready') {
              gotReady = true;
              window.clearTimeout(handshakeTimeout);
              updateStatus(isPausedRef.current ? 'paused' : 'listening');
              setLiveCaption('Canal de voz en vivo listo');
            } else if (msg.type === 'input_transcript' && msg.text) {
              currentUserTurnRef.current += msg.text;
              setLiveCaption(currentUserTurnRef.current.trim());
            } else if (msg.type === 'output_transcript' && msg.text) {
              currentModelTurnRef.current += msg.text;
              setLiveCaption(currentModelTurnRef.current.trim());
            } else if (msg.type === 'audio' && msg.data) {
              const outCtx = outputCtxRef.current;
              const outAnalyser = outputAnalyserRef.current;
              if (!outCtx || !outAnalyser) return;
              if (outCtx.state === 'suspended') {
                void outCtx.resume();
              }

              if (currentUserTurnRef.current.trim()) {
                turnsRef.current.push({
                  role: 'user',
                  text: currentUserTurnRef.current.trim(),
                });
                currentUserTurnRef.current = '';
              }

              const pcmFloat = base64Pcm16ToFloat32(msg.data);
              const audioBuffer = outCtx.createBuffer(1, pcmFloat.length, 24000);
              audioBuffer.copyToChannel(pcmFloat as Float32Array<ArrayBuffer>, 0);

              const bufSource = outCtx.createBufferSource();
              bufSource.buffer = audioBuffer;
              bufSource.connect(outAnalyser);

              const startAt = Math.max(outCtx.currentTime, nextStartTimeRef.current);
              bufSource.start(startAt);
              nextStartTimeRef.current = startAt + audioBuffer.duration;
              activeSourcesRef.current.add(bufSource);
              updateStatus('speaking');

              bufSource.onended = () => {
                activeSourcesRef.current.delete(bufSource);
                if (activeSourcesRef.current.size === 0 && !cancelled) {
                  updateStatus(isPausedRef.current ? 'paused' : 'listening');
                }
              };
            } else if (msg.type === 'interrupted') {
              stopAllPlayback();
              updateStatus(isPausedRef.current ? 'paused' : 'listening');
            } else if (msg.type === 'turn_complete') {
              if (currentModelTurnRef.current.trim()) {
                turnsRef.current.push({
                  role: 'assistant',
                  text: currentModelTurnRef.current.trim(),
                });
                currentModelTurnRef.current = '';
              }
            } else if (msg.type === 'error') {
              window.clearTimeout(handshakeTimeout);
              activateHttpVoiceFallback();
            }
          } catch {
            // ignore malformed JSON
          }
        };

        ws.onerror = () => {
          window.clearTimeout(handshakeTimeout);
          if (cancelled || transportModeRef.current !== 'live_ws') return;
          if (!gotReady && attempt < 1) {
            connectLiveWebSocket(attempt + 1);
          } else {
            activateHttpVoiceFallback();
          }
        };

        ws.onclose = () => {
          window.clearTimeout(handshakeTimeout);
          if (cancelled || transportModeRef.current !== 'live_ws') return;
          if (!gotReady && attempt < 1) {
            connectLiveWebSocket(attempt + 1);
          } else {
            activateHttpVoiceFallback();
          }
        };
      };

      if (
        typeof window !== 'undefined' &&
        window.location.hostname.endsWith('.vercel.app')
      ) {
        activateHttpVoiceFallback();
      } else {
        connectLiveWebSocket(0);
      }
      void attachMicrophonePipeline(false);
    };

    void startLiveSession();

    return () => {
      cancelled = true;
      cleanupSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, voiceName, language, retryNonce]);

  if (!isOpen) return null;

  const persistTranscriptsIfAny = async (): Promise<ConversationThread | undefined> => {
    if (currentUserTurnRef.current.trim()) {
      turnsRef.current.push({ role: 'user', text: currentUserTurnRef.current.trim() });
      currentUserTurnRef.current = '';
    }
    if (currentModelTurnRef.current.trim()) {
      turnsRef.current.push({ role: 'assistant', text: currentModelTurnRef.current.trim() });
      currentModelTurnRef.current = '';
    }
    if (turnsRef.current.length === 0) return undefined;

    try {
      const resp = await fetch('/api/conversations/voice-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: activeConvIdRef.current,
          turns: turnsRef.current,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { conversation?: ConversationThread };
        return data.conversation;
      }
    } catch {
      // ignore persistence failure on close
    }
    return undefined;
  };

  const handleOrbOrMainAction = () => {
    if (outputCtxRef.current && outputCtxRef.current.state === 'suspended') {
      void outputCtxRef.current.resume().catch(() => undefined);
    }

    if (!micReady) {
      void attachMicrophonePipeline(true);
      return;
    }

    if (transportMode === 'http_fallback') {
      if (status === 'speaking') {
        stopAllPlayback();
        updateStatus('listening');
        setLiveCaption('Toca el micrófono para hablar');
        return;
      }
      if (status === 'processing') return;
      toggleFallbackRecording();
      return;
    }

    if (status === 'speaking') {
      stopAllPlayback();
      updateStatus(isPausedRef.current ? 'paused' : 'listening');
      setLiveCaption('Chepe AI te escucha');
      return;
    }
    const nextPaused = !isPausedRef.current;
    isPausedRef.current = nextPaused;
    updateStatus(nextPaused ? 'paused' : 'listening');
    setLiveCaption(nextPaused ? 'Micrófono en pausa' : 'Chepe AI te escucha');
  };

  const handleCancel = () => {
    cleanupSession();
    onClose();
  };

  const handleSwitchKeyboard = async () => {
    const saved = await persistTranscriptsIfAny();
    cleanupSession();
    onSwitchToKeyboard(saved);
  };

  const statusHeadline =
    status === 'connecting'
      ? 'Conectando...'
      : status === 'processing'
        ? 'Pensando respuesta...'
        : status === 'speaking'
          ? 'Chepe AI está hablando...'
          : !micReady
            ? 'Voz lista (micrófono pendiente)'
            : status === 'paused'
              ? 'En pausa...'
              : transportMode === 'http_fallback'
                ? isFallbackRecording
                  ? 'Grabando tu voz...'
                  : 'Toca para hablar...'
                : 'Habla ahora...';

  const badgeLabel =
    status === 'connecting'
      ? 'Conectando'
      : !micReady
        ? 'Sin mic'
        : status === 'paused'
          ? 'En pausa'
          : transportMode === 'http_fallback'
            ? 'Voz HTTPS'
            : 'En vivo';

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto overflow-x-hidden text-white ${
        festive ? 'bg-[#031311]' : 'bg-[#03081C]'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Chat de voz con CHEPE AI"
    >
      {/* Stage Atmospheric Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background: festive
            ? 'radial-gradient(circle at 22% 50%, rgba(16, 185, 129, 0.2), transparent 44%), radial-gradient(circle at 78% 50%, rgba(245, 158, 11, 0.18), transparent 44%), radial-gradient(circle at 50% 96%, rgba(190, 18, 60, 0.22), transparent 48%), linear-gradient(180deg, #020E0D 0%, #05201B 55%, #031311 100%)'
            : 'radial-gradient(circle at 22% 50%, rgba(14, 165, 233, 0.22), transparent 44%), radial-gradient(circle at 78% 50%, rgba(168, 85, 247, 0.22), transparent 44%), radial-gradient(circle at 50% 96%, rgba(56, 189, 248, 0.28), transparent 48%), linear-gradient(180deg, #020617 0%, #051135 55%, #03081C 100%)',
        }}
      />

      {/* Top Stage Header */}
      <div className="relative z-10 flex items-start justify-between px-4 sm:px-8 pt-4 sm:pt-6">
        <div className="hidden sm:flex items-center">
          <RobotMascot
            size="sm"
            festive={festive}
            className={`w-24 h-24 sm:w-28 sm:h-28 ${
              festive
                ? 'drop-shadow-[0_0_24px_rgba(251,191,36,0.35)]'
                : 'drop-shadow-[0_0_24px_rgba(56,189,248,0.45)]'
            }`}
          />
        </div>

        {/* Center Brand Title */}
        <div className="flex flex-col items-center text-center mx-auto">
          {festive ? (
            <Snowflake className="w-6 h-6 text-amber-300 mb-0.5 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]" />
          ) : (
            <Crown className="w-6 h-6 text-amber-400 mb-0.5 drop-shadow-[0_0_8px_rgba(251,191,36,0.6)]" />
          )}
          <h2 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-none">
            <span className="text-white">Chepe</span>{' '}
            <span
              className={`bg-clip-text text-transparent bg-gradient-to-r ${
                festive
                  ? 'from-emerald-300 via-amber-200 to-amber-400'
                  : 'from-sky-400 to-cyan-300'
              }`}
            >
              AI
            </span>
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm italic text-slate-200/90">
            Tu inteligencia artificial, siempre contigo
          </p>
        </div>

        {/* Top-right Status Capsule & Voice Settings */}
        <div className="flex items-center gap-2 shrink-0 relative">
          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium text-white ${
              festive
                ? 'border-amber-400/35 bg-[#06241E]/90'
                : 'border-blue-400/35 bg-[#071438]/90'
            }`}
          >
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                !micReady
                  ? 'bg-amber-400'
                  : status === 'connecting' || status === 'processing'
                    ? 'bg-amber-400'
                    : status === 'paused'
                      ? 'bg-slate-400'
                      : 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
              }`}
            />
            <span>{badgeLabel}</span>
          </div>

          {transportMode === 'http_fallback' && (
            <button
              type="button"
              onClick={() => setRetryNonce((n) => n + 1)}
              className={`w-9 h-9 rounded-full border flex items-center justify-center text-slate-200 transition-colors cursor-pointer ${
                festive
                  ? 'border-amber-400/35 bg-[#06241E]/90 hover:border-amber-300'
                  : 'border-blue-400/35 bg-[#071438]/90 hover:border-cyan-400'
              }`}
              title="Reintentar canal Live WebSocket"
              aria-label="Reintentar canal Live"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowVoiceMenu((s) => !s)}
            className={`w-9 h-9 rounded-full border flex items-center justify-center text-slate-200 transition-colors cursor-pointer ${
              festive
                ? 'border-amber-400/35 bg-[#06241E]/90 hover:border-amber-300'
                : 'border-blue-400/35 bg-[#071438]/90 hover:border-cyan-400'
            }`}
            aria-label="Opciones de voz"
            title="Elegir voz y configuración"
          >
            <Settings className="w-4 h-4" />
          </button>

          {showVoiceMenu && (
            <div
              className={`absolute right-0 top-12 w-56 p-3 rounded-xl border shadow-2xl space-y-2.5 z-30 ${
                festive
                  ? 'border-amber-400/35 bg-[#06241E]'
                  : 'border-blue-400/35 bg-[#071438]'
              }`}
            >
              <div className="text-xs font-semibold text-slate-200">Voz de Chepe AI</div>
              <div className="grid grid-cols-1 gap-1">
                {(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'] as VoiceName[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setVoiceName(v);
                      setShowVoiceMenu(false);
                    }}
                    className={`text-left px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      voiceName === v
                        ? festive
                          ? 'bg-emerald-700 text-white'
                          : 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowVoiceMenu(false);
                  cleanupSession();
                  onOpenSettings();
                }}
                className={`w-full pt-2 border-t text-left text-xs hover:underline cursor-pointer ${
                  festive ? 'border-amber-400/20 text-amber-300' : 'border-blue-400/20 text-sky-400'
                }`}
              >
                Abrir Memoria y Privacidad
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Center Acoustic Wave Stage + Concentric Glowing Mic Ring */}
      <div className="relative z-10 flex flex-col items-center justify-center px-4 sm:px-10 my-auto py-4">
        <div className="relative w-full max-w-5xl flex items-center justify-center">
          {/* Translucent Dual Waveform Container */}
          <div
            className={`w-full h-36 sm:h-44 rounded-3xl border backdrop-blur-md px-4 sm:px-8 flex items-center justify-between gap-4 ${
              festive
                ? 'border-amber-400/25 bg-[#051C18]/70 shadow-[0_0_50px_rgba(16,185,129,0.18)]'
                : 'border-blue-400/30 bg-[#050E2A]/65 shadow-[0_0_50px_rgba(37,99,235,0.2)]'
            }`}
          >
            {/* Left Bars (User Mic) */}
            <div className="flex-1 flex items-center justify-end gap-[3px] sm:gap-1.5 h-24 pr-16 sm:pr-24">
              {leftBars.map((val, idx) => (
                <div
                  key={`l_${idx}`}
                  className={`w-1 sm:w-1.5 rounded-full bg-gradient-to-t transition-[height] duration-75 ${
                    festive
                      ? 'from-emerald-600 via-emerald-400 to-teal-200'
                      : 'from-blue-500 via-cyan-400 to-sky-200'
                  }`}
                  style={{
                    height: `${Math.round(val * 100)}%`,
                    opacity: 0.45 + val * 0.55,
                  }}
                />
              ))}
            </div>

            {/* Right Bars (AI Output) */}
            <div className="flex-1 flex items-center justify-start gap-[3px] sm:gap-1.5 h-24 pl-16 sm:pl-24">
              {rightBars.map((val, idx) => (
                <div
                  key={`r_${idx}`}
                  className={`w-1 sm:w-1.5 rounded-full bg-gradient-to-t transition-[height] duration-75 ${
                    festive
                      ? 'from-rose-600 via-amber-400 to-amber-200'
                      : 'from-indigo-500 via-purple-500 to-fuchsia-300'
                  }`}
                  style={{
                    height: `${Math.round(val * 100)}%`,
                    opacity: 0.45 + val * 0.55,
                  }}
                />
              ))}
            </div>
          </div>

          {/* Center Orbital Glowing Microphone Button */}
          <button
            type="button"
            onClick={handleOrbOrMainAction}
            aria-label={
              !micReady
                ? 'Activar micrófono'
                : isFallbackRecording
                  ? 'Enviar mensaje de voz'
                  : status === 'paused'
                    ? 'Reanudar micrófono'
                    : 'Hablar o pausar voz'
            }
            className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-32 h-32 sm:w-40 sm:h-40 rounded-full p-[4px] hover:scale-[1.03] transition-transform cursor-pointer ${
              isFallbackRecording
                ? 'bg-gradient-to-tr from-rose-500 via-amber-400 to-rose-400 shadow-[0_0_45px_rgba(244,63,94,0.6)]'
                : festive
                  ? 'bg-gradient-to-tr from-emerald-400 via-amber-300 to-rose-500 shadow-[0_0_45px_rgba(251,191,36,0.42),0_0_75px_rgba(16,185,129,0.28)]'
                  : 'bg-gradient-to-tr from-cyan-400 via-blue-500 to-fuchsia-500 shadow-[0_0_45px_rgba(56,189,248,0.6),0_0_75px_rgba(168,85,247,0.35)]'
            }`}
          >
            <div
              className={`w-full h-full rounded-full p-2.5 flex items-center justify-center ${
                festive ? 'bg-[#041B17]' : 'bg-[#061235]'
              }`}
            >
              <div
                className={`w-full h-full rounded-full border-2 flex items-center justify-center shadow-inner ${
                  festive
                    ? 'border-amber-300/60 bg-gradient-to-b from-[#0A332B] to-[#041814]'
                    : 'border-cyan-300/60 bg-gradient-to-b from-[#0C245E] to-[#050E2A]'
                }`}
              >
                {!micReady ? (
                  <MicOff className="w-12 h-12 sm:w-14 sm:h-14 text-amber-300" />
                ) : isFallbackRecording ? (
                  <Send className="w-11 h-11 sm:w-12 sm:h-12 text-rose-200" />
                ) : status === 'paused' ? (
                  <MicOff className="w-12 h-12 sm:w-14 sm:h-14 text-slate-300" />
                ) : (
                  <Mic
                    className={`w-12 h-12 sm:w-14 sm:h-14 ${
                      festive
                        ? 'text-amber-200 drop-shadow-[0_0_16px_rgba(251,191,36,0.75)]'
                        : 'text-cyan-200 drop-shadow-[0_0_16px_rgba(34,211,238,0.8)]'
                    }`}
                  />
                )}
              </div>
            </div>
          </button>
        </div>

        {/* Status Bar */}
        <div
          className={`mt-6 sm:mt-8 w-full max-w-md px-5 py-3 rounded-full border flex items-center gap-4 ${
            festive
              ? 'border-amber-400/40 bg-[#051A17]/90 shadow-[0_0_25px_rgba(16,185,129,0.2)]'
              : 'border-blue-400/45 bg-[#061130]/90 shadow-[0_0_25px_rgba(37,99,235,0.25)]'
          }`}
        >
          <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
            <span className={`w-1 h-3 rounded-full ${festive ? 'bg-emerald-400' : 'bg-cyan-400'}`} />
            <span className={`w-1 h-5 rounded-full ${festive ? 'bg-amber-300' : 'bg-sky-400'}`} />
            <span className={`w-1 h-7 rounded-full ${festive ? 'bg-emerald-300' : 'bg-cyan-300'}`} />
            <span className={`w-1 h-4 rounded-full ${festive ? 'bg-rose-400' : 'bg-blue-400'}`} />
          </div>
          <div className="min-w-0 flex-1 text-center pr-4">
            <div className="text-base sm:text-lg font-semibold text-white leading-tight">
              {statusHeadline}
            </div>
            <div
              className={`mt-0.5 text-xs sm:text-sm line-clamp-2 ${
                festive ? 'text-amber-200' : 'text-sky-300'
              }`}
            >
              {liveCaption}
            </div>
          </div>
        </div>

        {/* Actionable Microphone Recovery & Direct Voice Input when Iframe/Site Blocks Mic */}
        {!micReady && (
          <div className="mt-4 w-full max-w-md rounded-2xl border border-amber-400/35 bg-black/35 backdrop-blur-md p-3.5 space-y-2.5 text-center">
            <p className="text-xs text-amber-100/95 leading-relaxed">
              {micBlockedReason ||
                'Toca "Activar micrófono" para otorgar acceso en esta pestaña o habla con el micrófono de tu teclado abajo.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void attachMicrophonePipeline(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Activar micrófono</span>
              </button>
              {isInsideIframe && typeof window !== 'undefined' && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300/40 bg-white/10 hover:bg-white/15 text-xs font-medium text-amber-100"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir en Chrome</span>
                </a>
              )}
            </div>
            <form onSubmit={(e) => void handleSendQuickVoiceText(e)} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={quickTextInput}
                onChange={(e) => setQuickTextInput(e.target.value)}
                placeholder="Escribe o usa el mic del teclado para oír a Chepe AI..."
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-white/20 bg-black/40 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-300"
              />
              <button
                type="submit"
                disabled={!quickTextInput.trim()}
                className="p-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white cursor-pointer shrink-0"
                aria-label="Enviar y escuchar respuesta"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Bottom Stage Controls + Glowing Podium */}
      <div className="relative z-10 pb-6 sm:pb-8 pt-2 flex flex-col items-center">
        <div className="flex items-center justify-center gap-8 sm:gap-12">
          <button
            type="button"
            onClick={handleCancel}
            className="flex flex-col items-center gap-2 group cursor-pointer"
          >
            <span
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border flex items-center justify-center text-white group-hover:border-red-400 group-hover:text-red-300 transition-colors ${
                festive
                  ? 'border-amber-300/35 bg-[#07221D]/90'
                  : 'border-blue-300/35 bg-[#08153B]/90'
              }`}
            >
              <X className="w-5 h-5" />
            </span>
            <span className="text-xs font-medium text-slate-200">Cancelar</span>
          </button>

          <button
            type="button"
            onClick={handleOrbOrMainAction}
            className="flex flex-col items-center gap-2 group cursor-pointer"
          >
            <span
              className={`w-16 h-16 sm:w-18 sm:h-18 rounded-full p-[3px] group-hover:scale-105 transition-transform ${
                festive
                  ? 'bg-gradient-to-tr from-emerald-400 via-amber-300 to-rose-500 shadow-[0_0_28px_rgba(251,191,36,0.45)]'
                  : 'bg-gradient-to-tr from-cyan-400 via-blue-500 to-fuchsia-500 shadow-[0_0_28px_rgba(56,189,248,0.5)]'
              }`}
            >
              <span
                className={`w-full h-full rounded-full flex items-center justify-center text-white ${
                  festive ? 'bg-[#051B17]' : 'bg-[#07153B]'
                }`}
              >
                {!micReady ? (
                  <Mic className={`w-6 h-6 ${festive ? 'text-amber-300' : 'text-cyan-300'}`} />
                ) : transportMode === 'http_fallback' ? (
                  isFallbackRecording ? (
                    <Send className="w-6 h-6 text-rose-300" />
                  ) : status === 'speaking' ? (
                    <Square className="w-6 h-6 fill-white text-white" />
                  ) : (
                    <Mic className={`w-6 h-6 ${festive ? 'text-amber-300' : 'text-cyan-300'}`} />
                  )
                ) : status === 'paused' ? (
                  <Mic className={`w-6 h-6 ${festive ? 'text-amber-300' : 'text-cyan-300'}`} />
                ) : (
                  <Square className="w-6 h-6 fill-white text-white" />
                )}
              </span>
            </span>
            <span className="text-xs font-semibold text-white">
              {!micReady
                ? 'Activar mic'
                : transportMode === 'http_fallback'
                  ? isFallbackRecording
                    ? 'Enviar'
                    : status === 'speaking'
                      ? 'Detener'
                      : 'Hablar'
                  : status === 'paused'
                    ? 'Reanudar'
                    : 'Detener'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleSwitchKeyboard()}
            className="flex flex-col items-center gap-2 group cursor-pointer"
          >
            <span
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border flex items-center justify-center text-white transition-colors ${
                festive
                  ? 'border-amber-300/35 bg-[#07221D]/90 group-hover:border-amber-300 group-hover:text-amber-200'
                  : 'border-blue-300/35 bg-[#08153B]/90 group-hover:border-cyan-400 group-hover:text-cyan-300'
              }`}
            >
              <Keyboard className="w-5 h-5" />
            </span>
            <span className="text-xs font-medium text-slate-200">Teclado</span>
          </button>
        </div>

        {/* Glowing stage floor arc */}
        <div
          aria-hidden="true"
          className={`mt-4 w-[85%] max-w-3xl h-1.5 rounded-full bg-gradient-to-r from-transparent to-transparent ${
            festive
              ? 'via-amber-300/80 shadow-[0_0_25px_rgba(251,191,36,0.55)]'
              : 'via-cyan-400/75 shadow-[0_0_25px_rgba(56,189,248,0.65)]'
          }`}
        />
      </div>
    </div>
  );
};
