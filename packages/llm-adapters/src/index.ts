import { OllamaAdapter } from './ollama.js';
import { OpenAICompatibleAdapter } from './openai.js';
import { VisionBrainsAdapter } from './vision-brains.js';
import type { LlmAdapter } from './types.js';

export * from './types.js';
export * from './ollama.js';
export * from './openai.js';
export * from './vision-brains.js';

export interface LlmFactoryConfig {
  provider: 'ollama' | 'openai-compatible' | 'vision-brains';
  ollamaBaseUrl: string;
  ollamaModel: string;
  remoteBaseUrl?: string;
  remoteApiKey?: string;
  remoteModel?: string;
  brainsBaseUrl?: string;
}

export function createLlmAdapter(config: LlmFactoryConfig): LlmAdapter {
  if (config.provider === 'vision-brains') {
    return new VisionBrainsAdapter({
      baseUrl: config.brainsBaseUrl ?? 'http://127.0.0.1:8080',
      defaultModel: 'vision-brains',
    });
  }

  if (config.provider === 'openai-compatible') {
    return new OpenAICompatibleAdapter({
      baseUrl: config.remoteBaseUrl ?? '',
      apiKey: config.remoteApiKey ?? '',
      defaultModel: config.remoteModel || config.ollamaModel,
    });
  }

  return new OllamaAdapter({
    baseUrl: config.ollamaBaseUrl,
    defaultModel: config.ollamaModel,
  });
}
