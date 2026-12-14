import { OllamaAdapter } from './ollama.js';
import { OpenAICompatibleAdapter } from './openai.js';
import type { LlmAdapter } from './types.js';

export * from './types.js';
export * from './ollama.js';
export * from './openai.js';

export interface LlmFactoryConfig {
  provider: 'ollama' | 'openai-compatible';
  ollamaBaseUrl: string;
  ollamaModel: string;
  remoteBaseUrl?: string;
  remoteApiKey?: string;
  remoteModel?: string;
}

export function createLlmAdapter(config: LlmFactoryConfig): LlmAdapter {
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
