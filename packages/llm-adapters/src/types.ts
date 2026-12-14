export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmGenerateOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LlmResult {
  content: string;
  model: string;
  provider: string;
  latencyMs: number;
}

export interface LlmStreamChunk {
  delta: string;
  done: boolean;
}

export interface LlmHealthStatus {
  available: boolean;
  provider: string;
  model: string;
  error?: string;
}

export interface LlmAdapter {
  readonly providerName: string;
  readonly defaultModel: string;
  healthCheck(): Promise<LlmHealthStatus>;
  listModels(): Promise<string[]>;
  chat(messages: LlmMessage[], options?: LlmGenerateOptions): Promise<LlmResult>;
  chatStream(messages: LlmMessage[], options?: LlmGenerateOptions): AsyncGenerator<LlmStreamChunk, LlmResult, void>;
}

export class LlmUnavailableError extends Error {
  constructor(message: string, public readonly setupHint?: string) {
    super(message);
    this.name = 'LlmUnavailableError';
  }
}
