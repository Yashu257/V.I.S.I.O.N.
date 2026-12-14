# VISION

**Five Intelligences. One Conscious Experience.**

VISION is a personal multi-AI voice assistant ecosystem for Windows Desktop and Android Companion, built with a modular TypeScript monorepo, Electron + React desktop UI, Python voice processing service, SQLite persistence, and local-first LLM inference via Ollama.

## Five Assistants

| Assistant | Role | Color Identity |
|---|---|---|
| **V.I.S.I.O.N.** | Central Intelligence & Orchestrator (default) | Gold / Warm Amber |
| **J.A.R.V.I.S.** | Security AI | Orange / Red |
| **F.R.I.D.A.Y.** | Socialization AI | Purple / Blue |
| **E.D.I.T.H.** | Recreational AI | Dark Crimson / Charcoal |
| **W.A.L.L-E.** | Curiosity & Playfulness AI | Silver / Soft White |

## Quick Start

1. **Prerequisites**:
   - Node.js >= 22
   - Python >= 3.11 (for local voice service)
   - [Ollama](https://ollama.com) running locally with a model pulled (e.g. `ollama pull qwen2.5:0.5b`)
2. **Configure environment**:
   ```powershell
   copy .env.example .env
   ```
3. **Install & build Node workspaces**:
   ```powershell
   npm install
   npm run build
   ```
4. **Set up Python Voice Service** (optional for text-only, required for local STT/TTS/VAD):
   ```powershell
   .\scripts\setup-voice.ps1
   ```
5. **Run tests**:
   ```powershell
   npm test
   ```
6. **Start API & Desktop App**:
   ```powershell
   npm run dev:api
   npm --workspace=apps/desktop run start
   ```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Assistants](docs/ASSISTANTS.md)
- [Voice Engine](docs/VOICE_ENGINE.md)
- [API Reference](docs/API_REFERENCE.md)
- [Installation](docs/INSTALLATION.md)
- [Development](docs/DEVELOPMENT.md)
- [Android Setup](docs/ANDROID_SETUP.md)
- [Security](docs/SECURITY.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Changelog](CHANGELOG.md)
