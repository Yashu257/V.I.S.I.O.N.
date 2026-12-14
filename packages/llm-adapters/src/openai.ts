import {
  type LlmAdapter,
  type LlmGenerateOptions,
  type LlmHealthStatus,
  type LlmMessage,
  type LlmResult,
  type LlmStreamChunk,
  LlmUnavailableError,
} from './types.js';

export interface OpenAICompatibleConfig {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
}

export class OpenAICompatibleAdapter implements LlmAdapter {
  readonly providerName = 'openai-compatible';
  readonly defaultModel: string;
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(config: OpenAICompatibleConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.apiKey = config.apiKey;
    this.defaultModel = config.defaultModel;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      h['Authorization'] = `Bearer ${this.apiKey}`;
    }
    return h;
  }

  async healthCheck(): Promise<LlmHealthStatus> {
    if (!this.baseUrl) {
      return {
        available: false,
        provider: this.providerName,
        model: this.defaultModel,
        error: 'REMOTE_LLM_BASE_URL is not configured',
      };
    }
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(5000),
      });
      return {
        available: response.ok,
        provider: this.providerName,
        model: this.defaultModel,
        error: response.ok ? undefined : `HTTP ${response.status}`,
      };
    } catch (error) {
      return {
        available: false,
        provider: this.providerName,
        model: this.defaultModel,
        error: error instanceof Error ? error.message : 'Unable to reach remote LLM',
      };
    }
  }

  async listModels(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/models`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      throw new LlmUnavailableError(`Remote LLM returned HTTP ${response.status}`);
    }
    const data = (await response.json()) as { data?: Array<{ id: string }> };
    return (data.data ?? []).map((m) => m.id);
  }

  async chat(messages: LlmMessage[], options?: LlmGenerateOptions): Promise<LlmResult> {
    const start = Date.now();
    const model = options?.model ?? this.defaultModel;

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      signal: options?.signal,
      body: JSON.stringify({
        model,
        messages,
        temperature: options?.temperature ?? 0.7,
        max_tokens: options?.maxTokens ?? 512,
        stream: false,
      }),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new LlmUnavailableError(`Remote LLM error (${response.status}): ${text}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return {
      content: (data.choices?.[0]?.message?.content ?? '').trim(),
      model,
      provider: this.providerName,
      latencyMs: Date.now() - start,
    };
  }

  async *chatStream(
    messages: LlmMessage[],
    options?: LlmGenerateOptions
  ): AsyncGenerator<LlmStreamChunk, LlmResult, void> {
    const start = Date.now();
    const model = options?.model ?? this.defaultModel;

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      signal: options?.signal,
      body: JSON.stringify({
        model,
        messages,
        temperature: options?.temperature ?? 0.7,
        max_tokens: options?.maxTokens ?? 512,
        stream: true,
      }),
    });

    if (!response.ok || !response.body) {
      const text = await response.text().catch(() => '');
      throw new LlmUnavailableError(`Remote LLM stream error (${response.status}): ${text}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === '[DONE]') {
            break;
          }
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content ?? '';
          if (delta) {
            fullContent += delta;
            yield { delta, done: false };
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    return {
      content: fullContent.trim(),
      model,
      provider: this.providerName,
      latencyMs: Date.now() - start,
    };
  }
}
