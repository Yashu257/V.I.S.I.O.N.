import {
  History,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  Settings,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AssistantId,
  AssistantProfile,
  AssistantState,
  Conversation,
  Message,
  UserSettings,
  WsServerEvent,
} from '@vision/shared-types';
import { VoiceAudioPipeline } from './audio/voicePipeline';
import { AssistantSelectorRow, MainAssistantOrb } from './components/AssistantOrb';
import { HistoryDrawer } from './components/HistoryDrawer';
import { MessageContent } from './components/MessageContent';
import { type ActivityStep, MultiAgentActivity } from './components/MultiAgentActivity';
import { SettingsDrawer } from './components/SettingsDrawer';

declare global {
  interface Window {
    visionDesktop?: {
      getApiUrl: () => Promise<string>;
      getServiceStatus: () => Promise<{ apiReady: boolean; voiceReady: boolean }>;
      getStartupEnabled: () => Promise<boolean>;
      setStartupEnabled: (enabled: boolean) => Promise<boolean>;
      minimizeWindow: () => Promise<void>;
      hideToTray: () => Promise<void>;
    };
  }
}

const DEFAULT_API_URL = 'http://127.0.0.1:3927';

export default function App() {
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const [assistants, setAssistants] = useState<AssistantProfile[]>([]);
  const [selectedId, setSelectedId] = useState<AssistantId>('vision');
  const [assistantState, setAssistantState] = useState<AssistantState>('idle');
  const [audioLevel, setAudioLevel] = useState(0);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [streamingText, setStreamingText] = useState('');
  const [delegatedSpecialists, setDelegatedSpecialists] = useState<AssistantId[]>([]);
  const [activitySteps, setActivitySteps] = useState<ActivityStep[]>([]);

  const [micActive, setMicActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showTextInput, setShowTextInput] = useState(true);
  const [textInput, setTextInput] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [startupEnabled, setStartupEnabled] = useState(true);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [llmAvailable, setLlmAvailable] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pipelineRef = useRef<VoiceAudioPipeline | null>(null);
  const activeReqIdRef = useRef<string | null>(null);
  const selectedIdRef = useRef<AssistantId>('vision');
  const activeConvRef = useRef<string | undefined>(undefined);

  selectedIdRef.current = selectedId;
  activeConvRef.current = activeConversationId;

  const activeAssistant = useMemo(
    () => assistants.find((a) => a.id === selectedId) ?? null,
    [assistants, selectedId]
  );

  const fetchPairingCode = useCallback(async (base: string) => {
    try {
      const res = await fetch(`${base}/api/v1/pairing-code`);
      if (res.ok) {
        const data = (await res.json()) as { code: string };
        setPairingCode(data.code);
      }
    } catch {
      // Ignore if offline
    }
  }, []);

  const refreshConversations = useCallback(async (base: string, assistantId?: AssistantId) => {
    try {
      const query = assistantId ? `?assistantId=${assistantId}` : '';
      const res = await fetch(`${base}/api/v1/conversations${query}`);
      if (res.ok) {
        const data = (await res.json()) as { conversations: Conversation[] };
        setConversations(data.conversations);
      }
    } catch {
      // Ignore
    }
  }, []);

  // Initialize desktop config, profiles, settings, and WebSocket
  useEffect(() => {
    let mounted = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const init = async () => {
      const resolvedUrl = (await window.visionDesktop?.getApiUrl()) ?? DEFAULT_API_URL;
      if (!mounted) return;
      setApiUrl(resolvedUrl);

      if (window.visionDesktop) {
        const startup = await window.visionDesktop.getStartupEnabled();
        if (mounted) setStartupEnabled(startup);
      }

      try {
        const [aRes, sRes, hRes] = await Promise.all([
          fetch(`${resolvedUrl}/api/v1/assistants`),
          fetch(`${resolvedUrl}/api/v1/settings`),
          fetch(`${resolvedUrl}/api/v1/health`),
        ]);
        if (aRes.ok) {
          const data = (await aRes.json()) as { assistants: AssistantProfile[] };
          if (mounted) setAssistants(data.assistants);
        }
        if (sRes.ok) {
          const data = (await sRes.json()) as { settings: UserSettings };
          if (mounted) {
            setSettings(data.settings);
            setSelectedId(data.settings.selectedAssistant || 'vision');
            setMuted(data.settings.voiceSettings.muted);
          }
        }
        if (hRes.ok) {
          const h = (await hRes.json()) as {
            llm?: { available: boolean };
            voice?: { available: boolean };
          };
          if (mounted) {
            setLlmAvailable(Boolean(h.llm?.available));
            setVoiceAvailable(Boolean(h.voice?.available));
          }
        }
        await refreshConversations(resolvedUrl);
        await fetchPairingCode(resolvedUrl);
      } catch {
        if (mounted) setErrorBanner('Connecting to VISION backend...');
      }

      const connectWs = () => {
        if (!mounted) return;
        const wsUrl = resolvedUrl.replace(/^http/, 'ws') + '/ws';
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (mounted) {
            setWsConnected(true);
            setErrorBanner(null);
          }
        };

        ws.onmessage = (evt) => {
          const msg = JSON.parse(evt.data as string) as WsServerEvent;
          if (msg.type === 'connection.ready') {
            setVoiceAvailable(msg.voiceServiceAvailable);
            setLlmAvailable(msg.llmAvailable);
          } else if (msg.type === 'assistant.state') {
            setAssistantState(msg.state);
            pipelineRef.current?.setAssistantSpeaking(msg.state === 'speaking');
          } else if (msg.type === 'chat.started') {
            setActiveConversationId(msg.conversationId);
            setStreamingText('');
            setDelegatedSpecialists([]);
            setActivitySteps(
              msg.assistantId === 'vision'
                ? [
                    {
                      id: `route-${msg.requestId}`,
                      assistantId: 'vision',
                      label: 'V.I.S.I.O.N. — Analyzing your request...',
                      status: 'running',
                    },
                  ]
                : []
            );
          } else if (msg.type === 'assistant.routing') {
            setActivitySteps((prev) => [
              ...prev.map((s) =>
                s.id.startsWith('route-')
                  ? { ...s, label: msg.summary, status: 'done' as const }
                  : s
              ),
            ]);
          } else if (msg.type === 'assistant.started') {
            setActivitySteps((prev) => [
              ...prev,
              {
                id: `spec-${msg.requestId}-${msg.assistantId}`,
                assistantId: msg.assistantId,
                label: msg.summary,
                status: 'running',
              },
            ]);
          } else if (msg.type === 'assistant.completed') {
            setActivitySteps((prev) =>
              prev.map((s) =>
                s.id === `spec-${msg.requestId}-${msg.assistantId}`
                  ? { ...s, label: msg.summary, status: 'done', latencyMs: msg.latencyMs }
                  : s
              )
            );
          } else if (msg.type === 'assistant.failed') {
            setActivitySteps((prev) =>
              prev.map((s) =>
                s.id === `spec-${msg.requestId}-${msg.assistantId}`
                  ? {
                      ...s,
                      label: `${msg.assistantName} — ${msg.timedOut ? 'Timed out' : 'Unavailable'}`,
                      status: 'failed',
                    }
                  : s
              )
            );
          } else if (msg.type === 'orchestration.completed') {
            if (msg.delegated) {
              setActivitySteps((prev) => [
                ...prev,
                {
                  id: `synth-${msg.requestId}`,
                  assistantId: 'vision',
                  label: `${msg.respondingAssistantName} — Combined ${msg.participatingSpecialists
                    .map((s) => s.toUpperCase())
                    .join(' + ')} findings.`,
                  status: 'done',
                },
              ]);
            }
          } else if (msg.type === 'chat.delegation') {
            setDelegatedSpecialists(msg.specialists);
          } else if (msg.type === 'chat.delta') {
            setStreamingText((prev) => prev + msg.delta);
          } else if (msg.type === 'voice.tts_chunk') {
            pipelineRef.current?.enqueueWavPlayback(msg.audioBase64);
          } else if (msg.type === 'chat.completed') {
            setStreamingText('');
            setDelegatedSpecialists([]);
            activeReqIdRef.current = null;
            const tempId = `temp-${msg.requestId}`;
            setMessages((prev) => [
              ...prev.filter(
                (m) =>
                  m.id !== tempId &&
                  m.id !== msg.response.userMessage.id &&
                  m.id !== msg.response.assistantMessage.id
              ),
              msg.response.userMessage,
              msg.response.assistantMessage,
            ]);
            void refreshConversations(resolvedUrl);
          } else if (msg.type === 'chat.cancelled' || msg.type === 'voice.interrupted') {
            setStreamingText('');
            setDelegatedSpecialists([]);
            activeReqIdRef.current = null;
            pipelineRef.current?.stopPlayback();
          } else if (msg.type === 'chat.error') {
            setStreamingText('');
            setErrorBanner(msg.error);
          }
        };

        ws.onclose = () => {
          if (mounted) {
            setWsConnected(false);
            reconnectTimer = setTimeout(connectWs, 2000);
          }
        };

        ws.onerror = () => {
          if (mounted) {
            setWsConnected(false);
          }
        };
      };

      connectWs();
    };

    void init();

    return () => {
      mounted = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      pipelineRef.current?.stop();
    };
  }, [fetchPairingCode, refreshConversations]);

  // Enumerate microphones when settings open
  useEffect(() => {
    if (!settingsOpen || !navigator.mediaDevices?.enumerateDevices) return;
    void navigator.mediaDevices.enumerateDevices().then((devices) => {
      setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
    });
  }, [settingsOpen]);

  const sendMessage = useCallback(
    (text: string, source: 'text' | 'voice' = 'text') => {
      const trimmed = text.trim();
      if (!trimmed || activeReqIdRef.current) return;

      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        setErrorBanner('Backend WebSocket is not connected yet.');
        return;
      }

      const reqId = crypto.randomUUID();
      activeReqIdRef.current = reqId;
      setErrorBanner(null);

      // Optimistic user message display
      setMessages((prev) => [
        ...prev,
        {
          id: `temp-${reqId}`,
          conversationId: activeConvRef.current ?? '',
          role: 'user',
          content: trimmed,
          timestamp: new Date().toISOString(),
          metadata: { source },
        },
      ]);

      ws.send(
        JSON.stringify({
          type: 'chat.send',
          requestId: reqId,
          assistantId: selectedIdRef.current,
          conversationId: activeConvRef.current,
          message: trimmed,
          source,
        })
      );
    },
    []
  );

  const handleInterrupt = useCallback(() => {
    pipelineRef.current?.stopPlayback();
    window.speechSynthesis?.cancel();
    wsRef.current?.send(
      JSON.stringify({
        type: 'voice.interrupt',
        requestId: activeReqIdRef.current ?? undefined,
      })
    );
  }, []);

  const toggleMic = useCallback(async () => {
    if (micActive) {
      pipelineRef.current?.stop();
      setMicActive(false);
      setAssistantState('idle');
      return;
    }

    const pipeline = new VoiceAudioPipeline({
      onAudioLevel: (lvl) => setAudioLevel(lvl),
      onSpeechStart: () => {
        setAssistantState('listening');
      },
      onSpeechEnd: async (wavBuffer) => {
        try {
          setAssistantState('thinking');
          const res = await fetch(`${apiUrl}/api/v1/voice/stt?sampleRate=16000`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: wavBuffer,
          });
          if (!res.ok) {
            const err = (await res.json().catch(() => ({}))) as { error?: string };
            setErrorBanner(
              err.error || 'Voice STT service is not running. Start services/voice or use text chat.'
            );
            setAssistantState('listening');
            return;
          }
          const stt = (await res.json()) as { text: string };
          if (stt.text?.trim()) {
            sendMessage(stt.text.trim(), 'voice');
          } else {
            setAssistantState('listening');
          }
        } catch {
          setErrorBanner('Unable to reach voice STT service.');
          setAssistantState('idle');
        }
      },
      onBargeIn: () => {
        handleInterrupt();
      },
      onError: (msg) => {
        setErrorBanner(msg);
        setMicActive(false);
      },
    });

    pipeline.configure({
      muted,
      bargeInEnabled: settings?.voiceSettings.bargeInEnabled ?? true,
      silenceDurationMs: settings?.voiceSettings.silenceDurationMs ?? 850,
      vadThreshold: settings?.voiceSettings.vadThreshold ?? 0.5,
    });

    await pipeline.start(
      settings?.voiceSettings.inputDeviceId,
      settings?.voiceSettings.echoCancellation ?? true,
      settings?.voiceSettings.noiseSuppression ?? true
    );
    pipelineRef.current = pipeline;
    setMicActive(true);
    setAssistantState('listening');
  }, [apiUrl, handleInterrupt, micActive, muted, sendMessage, settings]);

  const handleSelectAssistant = (id: AssistantId) => {
    setSelectedId(id);
    setActiveConversationId(undefined);
    setMessages([]);
    setStreamingText('');
    setDelegatedSpecialists([]);
    setActivitySteps([]);
    wsRef.current?.send(JSON.stringify({ type: 'assistant.select', assistantId: id }));
  };

  const handleSubmitText = (e: FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) return;
    sendMessage(textInput, 'text');
    setTextInput('');
  };

  const handleLoadConversation = async (id: string) => {
    const res = await fetch(`${apiUrl}/api/v1/conversations/${id}`);
    if (res.ok) {
      const data = (await res.json()) as {
        conversation: Conversation & { messages: Message[] };
      };
      setSelectedId(data.conversation.assistantId);
      setActiveConversationId(data.conversation.id);
      setMessages(data.conversation.messages);
    }
  };

  const handleDeleteConversation = async (id: string) => {
    await fetch(`${apiUrl}/api/v1/conversations/${id}`, { method: 'DELETE' });
    if (activeConversationId === id) {
      setActiveConversationId(undefined);
      setMessages([]);
    }
    void refreshConversations(apiUrl);
  };

  const handleUpdateSettings = async (patch: {
    startupEnabled?: boolean;
    voiceSettings?: Partial<UserSettings['voiceSettings']>;
  }) => {
    const res = await fetch(`${apiUrl}/api/v1/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = (await res.json()) as { settings: UserSettings };
      setSettings(data.settings);
      pipelineRef.current?.configure({
        muted: data.settings.voiceSettings.muted,
        bargeInEnabled: data.settings.voiceSettings.bargeInEnabled,
        silenceDurationMs: data.settings.voiceSettings.silenceDurationMs,
        vadThreshold: data.settings.voiceSettings.vadThreshold,
      });
    }
  };

  const handleToggleStartup = async (enabled: boolean) => {
    setStartupEnabled(enabled);
    if (window.visionDesktop) {
      const applied = await window.visionDesktop.setStartupEnabled(enabled);
      setStartupEnabled(applied);
    }
    await handleUpdateSettings({ startupEnabled: enabled });
  };

  const statusLabel =
    assistantState === 'listening'
      ? 'Listening'
      : assistantState === 'thinking'
      ? delegatedSpecialists.length > 0
        ? `Consulting ${delegatedSpecialists.map((s) => s.toUpperCase()).join(', ')}`
        : 'Thinking'
      : assistantState === 'speaking'
      ? 'Speaking'
      : 'Ready';

  const recentMessages = messages.slice(-4);

  return (
    <div className="flex h-screen flex-col justify-between bg-[#FAF9F6] px-8 py-6 text-stone-900">
      {/* Top: Five Assistant Selectors */}
      <header className="flex flex-col items-center gap-3">
        <AssistantSelectorRow
          assistants={assistants}
          selectedId={selectedId}
          onSelect={handleSelectAssistant}
        />
        {errorBanner && (
          <div className="rounded-full bg-amber-100/80 px-4 py-1 text-xs text-amber-900">
            {errorBanner}
          </div>
        )}
      </header>

      {/* Center: Main Assistant Orb & Info */}
      <main className="flex flex-1 flex-col items-center justify-center gap-6">
        <MainAssistantOrb
          assistantId={selectedId}
          state={assistantState}
          audioLevel={audioLevel}
          onClick={assistantState === 'speaking' ? handleInterrupt : () => void toggleMic()}
        />

        <div className="max-w-md text-center">
          <div className="flex items-center justify-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
              {activeAssistant?.name ?? 'V.I.S.I.O.N.'}
            </h1>
            <span className="rounded-full bg-stone-200/70 px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
              {statusLabel}
            </span>
          </div>
          <p className="mt-1.5 text-sm text-stone-500">
            {activeAssistant?.description ??
              'Central AI that understands your intent and coordinates all specialists.'}
          </p>
        </div>

        {/* Multi-Agent Activity Panel (only when VISION orchestration events occur) */}
        {selectedId === 'vision' && <MultiAgentActivity steps={activitySteps} />}

        {/* Minimal Restrained Transcript */}
        {(recentMessages.length > 0 || streamingText) && (
          <div className="w-full max-w-xl space-y-2 rounded-2xl bg-white/75 p-4 shadow-sm ring-1 ring-stone-200/70 backdrop-blur-sm">
            <div className="max-h-56 space-y-2.5 overflow-y-auto pr-1 text-sm">
              {recentMessages.map((m) => {
                const specialists = m.metadata?.participatingSpecialists ?? [];
                const attribution =
                  m.role === 'assistant'
                    ? specialists.length > 0
                      ? `Coordinated by VISION · ${specialists.map((s) => s.toUpperCase()).join(' + ')}`
                      : m.metadata?.respondingAssistantName ?? activeAssistant?.name
                    : null;

                return (
                  <div
                    key={m.id}
                    className={m.role === 'user' ? 'text-right text-stone-500' : 'text-left text-stone-800'}
                  >
                    {attribution && (
                      <div className="mb-0.5 px-3 text-[10px] font-medium uppercase tracking-wider text-stone-400">
                        {attribution}
                      </div>
                    )}
                    <div className="inline-block max-w-[90%] rounded-xl px-3 py-1.5 text-left">
                      <MessageContent content={m.content} />
                    </div>
                  </div>
                );
              })}
              {streamingText && (
                <div className="text-left text-stone-800">
                  <div className="inline-block max-w-[90%] rounded-xl px-3 py-1.5">
                    <MessageContent content={streamingText} />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Bottom: Controls & Optional Text Input */}
      <footer className="mx-auto flex w-full max-w-xl flex-col items-center gap-3">
        {showTextInput && (
          <form
            onSubmit={handleSubmitText}
            className="flex w-full items-center gap-2 rounded-full bg-white px-4 py-2 shadow-sm ring-1 ring-stone-200/90"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={`Message ${activeAssistant?.displayName ?? 'VISION'}...`}
              className="flex-1 bg-transparent text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none"
            />
            {assistantState === 'speaking' || assistantState === 'thinking' ? (
              <button
                type="button"
                onClick={handleInterrupt}
                className="rounded-full bg-stone-900 p-2 text-white transition hover:bg-stone-700"
                title="Interrupt response"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!textInput.trim()}
                className="rounded-full bg-stone-900 p-2 text-white transition hover:bg-stone-700 disabled:opacity-30"
                title="Send message"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </form>
        )}

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void toggleMic()}
            className={`flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-medium shadow-sm transition ${
              micActive
                ? 'bg-amber-500 text-white hover:bg-amber-600'
                : 'bg-white text-stone-700 ring-1 ring-stone-200 hover:bg-stone-100'
            }`}
          >
            {micActive ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            {micActive ? 'Voice Active' : 'Start Voice'}
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              pipelineRef.current?.configure({ muted: next });
              void handleUpdateSettings({ voiceSettings: { muted: next } });
            }}
            className="rounded-full bg-white p-2.5 text-stone-600 shadow-sm ring-1 ring-stone-200 hover:bg-stone-100"
            title={muted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {muted ? <VolumeX className="h-4 w-4 text-red-500" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setShowTextInput((v) => !v)}
            className={`rounded-full p-2.5 shadow-sm ring-1 ring-stone-200 transition ${
              showTextInput ? 'bg-stone-900 text-white' : 'bg-white text-stone-600 hover:bg-stone-100'
            }`}
            title="Toggle text chat"
          >
            <MessageSquare className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="rounded-full bg-white p-2.5 text-stone-600 shadow-sm ring-1 ring-stone-200 hover:bg-stone-100"
            title="Conversation history"
          >
            <History className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="rounded-full bg-white p-2.5 text-stone-600 shadow-sm ring-1 ring-stone-200 hover:bg-stone-100"
            title="Settings"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-4 text-[11px] text-stone-400">
          <span>Backend: {wsConnected ? 'Connected' : 'Disconnected'}</span>
          <span>•</span>
          <span>LLM: {llmAvailable ? 'Connected' : 'Offline (start Ollama)'}</span>
          <span>•</span>
          <span>Voice: {voiceAvailable ? 'Ready' : 'Standby (start services/voice)'}</span>
        </div>
      </footer>

      <HistoryDrawer
        open={historyOpen}
        conversations={conversations}
        activeId={activeConversationId}
        onClose={() => setHistoryOpen(false)}
        onSelect={(id) => void handleLoadConversation(id)}
        onNewChat={() => {
          setActiveConversationId(undefined);
          setMessages([]);
          setHistoryOpen(false);
        }}
        onDelete={(id) => void handleDeleteConversation(id)}
      />

      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        audioDevices={audioDevices}
        startupEnabled={startupEnabled}
        pairingCode={pairingCode}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
        onToggleStartup={(enabled) => void handleToggleStartup(enabled)}
        onRefreshPairingCode={() => void fetchPairingCode(apiUrl)}
      />
    </div>
  );
}
