# Installation

## 1. Prerequisites
- Windows 10 or Windows 11
- Node.js >= 22 (`node -v`)
- Python >= 3.11 (`python --version`)
- [Ollama](https://ollama.com) with a local model:
  ```powershell
  ollama pull qwen2.5:0.5b
  ```
  (Or a larger model such as `llama3.2:3b` or `qwen2.5:7b` configured via `LLM_MODEL` in `.env`.)

## 2. Install & Build
```powershell
copy .env.example .env
npm install
npm run build
npm --workspace=apps/desktop run build
```

## 3. Set Up Local Voice Service
```powershell
.\scripts\setup-voice.ps1
```
Then start the voice service:
```powershell
cd services\voice
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 3928
```

## 4. Windows Installer & Automatic Startup
To build the Windows NSIS installer:
```powershell
cd apps\desktop
npx electron-builder --config electron-builder.yml --win
```
To register automatic startup at Windows login (without admin privileges):
```powershell
.\scripts\register-startup.ps1
```
To disable:
```powershell
.\scripts\register-startup.ps1 -Disable
```
