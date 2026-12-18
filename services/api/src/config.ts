import { randomBytes } from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export interface ApiConfig {
  port: number;
  host: string;
  logLevel: string;
  databasePath: string;
  llmProvider: 'ollama' | 'openai-compatible' | 'vision-brains';
  brainsBaseUrl: string;
  orchestrationTimeoutMs: number;
  ollamaBaseUrl: string;
  llmModel: string;
  remoteLlmBaseUrl: string;
  remoteLlmApiKey: string;
  remoteLlmModel: string;
  voiceServiceUrl: string;
  voiceWsUrl: string;
  allowedOrigins: string[];
  pairingSecret: string;
}

export function loadConfig(): ApiConfig {
  const allowedOriginsRaw =
    process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173,app://vision';

  return {
    port: Number(process.env.PORT ?? 3927),
    host: process.env.HOST ?? '127.0.0.1',
    logLevel: process.env.LOG_LEVEL ?? 'info',
    databasePath: process.env.DATABASE_PATH ?? './data/vision.db',
    llmProvider:
      (process.env.LLM_PROVIDER as 'ollama' | 'openai-compatible' | 'vision-brains') ?? 'ollama',
    brainsBaseUrl: process.env.BRAINS_BASE_URL ?? 'http://127.0.0.1:8080',
    orchestrationTimeoutMs: Number(process.env.ORCHESTRATION_TIMEOUT_MS ?? 45000),
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434',
    llmModel: process.env.LLM_MODEL ?? 'qwen2.5:0.5b',
    remoteLlmBaseUrl: process.env.REMOTE_LLM_BASE_URL ?? '',
    remoteLlmApiKey: process.env.REMOTE_LLM_API_KEY ?? '',
    remoteLlmModel: process.env.REMOTE_LLM_MODEL ?? '',
    voiceServiceUrl: process.env.VOICE_SERVICE_URL ?? 'http://127.0.0.1:3928',
    voiceWsUrl: process.env.VOICE_WS_URL ?? 'ws://127.0.0.1:3928/ws/voice',
    allowedOrigins: allowedOriginsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    pairingSecret: process.env.PAIRING_SECRET || randomBytes(16).toString('hex'),
  };
}
