# VISION WebSocket Connection Fix Report

## 1. Actual Root Cause

- Electron loads the production React renderer from `file:///E:/V.I.S.I.O.N/apps/desktop/dist-renderer/index.html`.
- When Chromium's `new WebSocket('ws://127.0.0.1:3927/ws')` connects from a `file://` origin, it sends `Origin: file://` (or `null`).
- `isOriginAllowed()` in `services/api/src/security.ts` previously only allowed `undefined` (no Origin), `ALLOWED_ORIGINS` (`http://localhost:5173`, `http://127.0.0.1:5173`, `app://vision`), or `http://localhost:*` / `http://127.0.0.1:*`.
- As a result, `wss.on('connection', ...)` in `services/api/src/app.ts` rejected the desktop renderer's WebSocket connection with `1008 Origin not allowed`, causing the UI to display `"Backend WebSocket is not connected yet."` even while REST `GET /api/v1/health` succeeded.

## 2. Expected vs Actual WebSocket URL

- **Expected by React renderer (`apps/desktop/renderer/src/App.tsx`)**: `ws://127.0.0.1:3927/ws`
- **Exposed by Node backend (`services/api/src/app.ts`)**: `ws://127.0.0.1:3927/ws`
- The URL, host, port, and path matched; only the `file://` Origin check during WebSocket connection handling rejected the connection.

## 3. Backend Status (Verified Live)

- **API (`127.0.0.1:3927`)**: Running (`PID 24172`), `status: ok`
- **LLM (Ollama `127.0.0.1:11434`)**: `available: true`, `provider: ollama`, `model: qwen2.5:0.5b`
- **Voice Service (`127.0.0.1:3928`)**: `available: true`

## 4. Files Changed

- [services/api/src/security.ts](file:///e:/V.I.S.I.O.N/services/api/src/security.ts): Updated `isOriginAllowed()` to allow `origin === 'file://'` and `origin === 'null'` for local Electron `file://` renderer connections (remote non-localhost connections still require Bearer token authentication).
- [apps/desktop/renderer/src/App.tsx](file:///e:/V.I.S.I.O.N/apps/desktop/renderer/src/App.tsx): Added explicit `wsConnected` state (`Backend: Connected / Disconnected`), defaulted `llmAvailable` to `false` until verified by `/api/v1/health` or `connection.ready`, and handled `ws.onerror` / `ws.onclose` status updates accurately.

## 5. Build & Typecheck Results

- `npm run build` (`tsc -b tsconfig.json`): **Passed** (exit code 0).
- `npm --workspace=apps/desktop run typecheck`: **Passed** (exit code 0).
- `npm --workspace=apps/desktop run build` (`vite build` + `tsc -p tsconfig.electron.json`): **Passed** (exit code 0).

## 6. Live WebSocket Conversation Test

Tested `ws://127.0.0.1:3927/ws` with `{ headers: { Origin: 'file://' } }` and sent:
`"Hello VISION. Introduce yourself and explain your five assistants."`

- `connection.ready`: `{"type":"connection.ready","assistantId":"vision","voiceServiceAvailable":true,"llmAvailable":true}`
- `chat.completed`: `model=qwen2.5:0.5b`, `len=798`, real Ollama response received without errors or duplicates.

## 7. Remaining Notes

- The running API child process (`PID 12448`) was replaced cleanly by Electron's auto-recovery (`PID 24172`) with the fixed `security.js`, so the already-open Electron renderer reconnects automatically over WebSocket without restarting the desktop launcher.
- The updated footer `Backend: Connected / Disconnected` indicator in `App.tsx` is built into `dist-renderer` and will appear on the next desktop UI reload/launch.
