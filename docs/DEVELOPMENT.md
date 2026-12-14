# Development Guide

## Running in Development

1. **Start Backend API**:
   ```powershell
   npm run dev:api
   ```
2. **Start Voice Service** (in a separate terminal):
   ```powershell
   cd services\voice
   .\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 3928 --reload
   ```
3. **Start Desktop Renderer + Electron**:
   ```powershell
   npm run dev:desktop
   ```
   And in another terminal:
   ```powershell
   $env:VITE_DEV_SERVER_URL="http://localhost:5173"
   npm --workspace=apps/desktop run start
   ```

## Building & Testing
```powershell
npm run build
npm test
```
