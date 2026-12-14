# Voice Engine

## Pipeline
`Microphone (Web Audio API)` -> `VAD (RMS / Silero)` -> `STT (faster-whisper)` -> `VISION / Assistant` -> `LLM Stream` -> `SentenceChunker` -> `TTS (Piper / Windows SAPI5)` -> `AudioContext Playback`

## Barge-In Interruption
- While the assistant is speaking, the desktop `VoiceAudioPipeline` continues monitoring microphone RMS energy (with `echoCancellation` and `noiseSuppression` enabled).
- If user speech exceeds the configured threshold (`bargeInEnabled = true`), playback stops immediately (`stopPlayback()`), and `voice.interrupt` is sent over WebSocket.
- `VoiceSessionController` increments the turn generation ID and aborts the active `AbortController`, cancelling any in-flight LLM stream and TTS synthesis so stale audio never plays.
