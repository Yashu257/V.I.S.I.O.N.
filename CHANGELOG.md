# Changelog

## [0.1.0] - 2026-12-09
### Added
- **Milestone 1 (VISION Core)**: Monorepo (`shared-types`, `assistant-profiles`, `database`, `llm-adapters`, `conversation`), SQLite with migrations via `node:sqlite`, Ollama & OpenAI-compatible LLM adapters, and Express + WebSocket API (`services/api`).
- **Milestone 2 (Voice Engine)**: `@vision/voice-adapters` (`HttpVoiceClient`, `SentenceChunker`, `VoiceSessionController`) and Python FastAPI voice service (`services/voice`) with `faster-whisper` STT, `silero-vad` / RMS VAD, `piper-tts` / Windows SAPI5 TTS, and barge-in cancellation.
- **Milestone 3 (Five Assistants & Orchestration)**: `@vision/orchestration` with hybrid intent routing (`direct`, `single`, `multi`), parallel specialist execution with timeouts, circular-delegation prevention, and VISION synthesis.
- **Milestone 4 (Desktop UI)**: Electron + React + Vite + Tailwind CSS minimal orb UI with 5 assistant selectors, 4-state animated orb, Web Audio microphone capture & barge-in, conversation history drawer, and settings/pairing drawer.
- **Milestone 5 (Windows Deployment)**: Electron single-instance lock, system tray, `--minimized` startup flag, `app.setLoginItemSettings` integration, `electron-builder.yml` NSIS config, and PowerShell setup/startup scripts.
- **Milestone 6 (Android Companion)**: Kotlin + Jetpack Compose companion app (`apps/android`) with 6-digit host pairing, token auth, WebSocket streaming, `AudioRecord` mic capture, and `AudioTrack` playback.
