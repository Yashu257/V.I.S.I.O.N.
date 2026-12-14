# API Reference (`/api/v1`)

Base URL (default): `http://127.0.0.1:3927`

## REST Endpoints

- `GET /api/v1/health` — Returns API status, LLM health, and Voice service availability.
- `GET /api/v1/assistants` — Lists all 5 assistant profiles.
- `GET /api/v1/assistants/:id` — Returns a single assistant profile (`vision | jarvis | friday | edith | wall-e`).
- `GET /api/v1/conversations?assistantId=...` — Lists conversations.
- `POST /api/v1/conversations` — Creates a conversation (`{ assistantId, title? }`).
- `GET /api/v1/conversations/:id` — Returns conversation metadata and message history.
- `DELETE /api/v1/conversations/:id` — Deletes a conversation.
- `POST /api/v1/chat` — Sends a chat message (`{ assistantId, conversationId?, message, source }`).
- `POST /api/v1/vision/orchestrate` — Runs VISION orchestration (`{ conversationId?, message, maxSpecialists?, timeoutMs? }`).
- `GET /api/v1/settings` — Returns persisted user settings.
- `PATCH /api/v1/settings` — Updates theme, selected assistant, startup flag, or voice settings.
- `GET /api/v1/pairing-code` — (Localhost only) Returns current 6-digit pairing code for Android.
- `POST /api/v1/devices/pair` — Pairs a device (`{ deviceName, deviceType, pairingCode }`) and returns a Bearer token.
- `GET /api/v1/devices` — Lists paired/revoked devices.
- `POST /api/v1/devices/:id/revoke` — Revokes a paired device token.
- `POST /api/v1/voice/stt` — Proxies WAV/PCM16 audio to `services/voice/stt`.
- `POST /api/v1/voice/tts` — Proxies text synthesis to `services/voice/tts`.
- `POST /api/v1/voice/vad` — Proxies PCM16 frame to `services/voice/vad`.

## WebSocket (`/ws`)

Client events:
- `ping`
- `assistant.select` (`{ assistantId }`)
- `chat.send` (`{ requestId, assistantId, conversationId?, message, source }`)
- `response.cancel` / `voice.interrupt` (`{ requestId? }`)

Server events:
- `connection.ready`, `assistant.selected`, `assistant.state` (`idle | listening | thinking | speaking`)
- `chat.started`, `chat.delegation`, `chat.delta`, `chat.completed`, `chat.cancelled`, `chat.error`
- `voice.tts_chunk`, `voice.tts_end`, `voice.interrupted`
