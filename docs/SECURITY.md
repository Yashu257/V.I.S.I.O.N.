# Security

- **Localhost by default**: `services/api` binds to `127.0.0.1` unless explicitly configured otherwise.
- **Origin & Rate Limiting**: CORS restricts browser origins (`ALLOWED_ORIGINS`) and Express applies per-IP rate limiting (120 req/min).
- **Device Authentication**: Non-localhost REST and WebSocket requests require a paired Bearer token (`Authorization: Bearer <token>` or `?token=...`). Tokens are stored as SHA-256 hashes in SQLite (`devices.token_hash`) and can be revoked via `POST /api/v1/devices/:id/revoke`.
- **No Raw Audio Persistence**: Microphone audio is processed in-memory for STT and is never saved to disk or SQLite by default.
- **No Unrestricted OS Access**: Phase 1 assistants are strictly conversational; no shell execution or arbitrary filesystem agents are exposed.
- **Secrets**: Never commit `.env` or API keys. Use `.env.example` as a template.
