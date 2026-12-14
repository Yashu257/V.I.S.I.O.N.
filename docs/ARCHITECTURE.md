# Architecture

## Monorepo Layout

```text
VISION/
├── apps/
│   ├── desktop/          # Electron main process, preload, React + Vite + Tailwind UI
│   └── android/          # Kotlin + Jetpack Compose Android companion
├── services/
│   ├── api/              # Express + WebSocket API server (port 3927)
│   └── voice/            # FastAPI Python voice service (port 3928)
├── packages/
│   ├── shared-types/     # Shared TypeScript interfaces, Zod schemas, WS protocol
│   ├── assistant-profiles/ # Five assistant identities & system prompts
│   ├── database/         # SQLite (node:sqlite) + versioned migrations
│   ├── llm-adapters/     # OllamaAdapter & OpenAICompatibleAdapter
│   ├── conversation/     # Conversation & context window manager
│   ├── voice-adapters/   # Voice HTTP client, SentenceChunker, VoiceSessionController
│   └── orchestration/    # VisionOrchestrator & hybrid intent router
├── scripts/              # Windows setup & startup scripts
├── tests/                # Unit, integration, and E2E tests
└── docs/                 # Project documentation
```

## Data Flow

1. **Text / Voice Input**: Desktop (or Android) captures user input. For voice, audio is endpointed via VAD and transcribed by `services/voice` (`/stt`).
2. **WebSocket / REST**: Input is sent to `services/api` (`ws://127.0.0.1:3927/ws` or `POST /api/v1/chat`).
3. **Orchestration**:
   - If an individual specialist (`jarvis`, `friday`, `edith`, `wall-e`) is selected, the request goes directly to that assistant's context.
   - If `vision` is selected, `VisionOrchestrator` determines `direct`, `single`, or `multi` delegation, runs selected specialists in parallel with timeouts, and synthesizes one unified answer.
4. **Streaming & Speech**: LLM tokens stream over WebSocket (`chat.delta`). When `source` is `voice` or `android`, `SentenceChunker` buffers complete sentences and calls `services/voice` (`/tts`), emitting `voice.tts_chunk` audio buffers.
5. **Barge-In**: Speaking or pressing Interrupt emits `voice.interrupt`, immediately stopping local audio playback and aborting the server-side LLM/TTS `AbortController`.
