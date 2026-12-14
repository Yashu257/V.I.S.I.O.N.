# Troubleshooting

- **`LLM offline` / `ECONNREFUSED 127.0.0.1:11434`**:
  - Start Ollama (`ollama serve`) and verify your model is pulled (`ollama list`).
- **`Voice STT service unreachable` (503)**:
  - Ensure `services/voice` is running on port `3928` (`.\scripts\setup-voice.ps1` then `uvicorn main:app --host 127.0.0.1 --port 3928`).
- **`ENOSPC` during `npm install` on Windows**:
  - If `C:` is low on disk space, point `TEMP`, `TMP`, and `npm_config_cache` to another drive with free space (e.g. `E:\.tmp`).
- **Android cannot connect to Windows host**:
  - Set `HOST=0.0.0.0` in `.env`, restart `services/api`, and ensure Windows Firewall allows TCP `3927` on your Private network.
