import {
  type LlmAdapter,
  type LlmGenerateOptions,
  type LlmHealthStatus,
  type LlmMessage,
  type LlmResult,
  type LlmStreamChunk,
  LlmUnavailableError,
} from './types.js';

export interface OllamaAdapterConfig {
  baseUrl: string;
  defaultModel: string;
}

export class OllamaAdapter implements LlmAdapter {
  readonly providerName = 'ollama';
  readonly defaultModel: string;
  private readonly baseUrl: string;

  constructor(config: OllamaAdapterConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.defaultModel = config.defaultModel;
  }

  async healthCheck(): Promise<LlmHealthStatus> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) {
        return {
          available: false,
          provider: this.providerName,
          model: this.defaultModel,
          error: `Ollama returned HTTP ${response.status}`,
        };
      }
      return {
        available: true,
        provider: this.providerName,
        model: this.defaultModel,
      };
    } catch (error) {
      return {
        available: false,
        provider: this.providerName,
        model: this.defaultModel,
        error: error instanceof Error ? error.message : 'Unable to reach Ollama',
      };
    }
  }

  async listModels(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      throw new LlmUnavailableError(
        `Ollama returned HTTP ${response.status} from /api/tags`,
        `Ensure Ollama is running at ${this.baseUrl}`
      );
    }
    const data = (await response.json()) as { models?: Array<{ name: string }> };
    return (data.models ?? []).map((m) => m.name);
  }

  async chat(messages: LlmMessage[], options?: LlmGenerateOptions): Promise<LlmResult> {
    const start = Date.now();
    const model = options?.model ?? this.defaultModel;

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: options?.signal,
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          options: {
            temperature: options?.temperature ?? 0.7,
            num_predict: options?.maxTokens ?? 512,
          },
        }),
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw error;
      }
      throw new LlmUnavailableError(
        `Failed to connect to Ollama at ${this.baseUrl}: ${error instanceof Error ? error.message : String(error)}`,
        `Start Ollama with "ollama serve" and ensure model "${model}" is pulled via "ollama pull ${model}".`
      );
    }

    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      throw new LlmUnavailableError(
        `Ollama error (${response.status}): ${bodyText}`,
        `Check that model "${model}" is installed: ollama pull ${model}`
      );
    }

    const data = (await response.json()) as { message?: { content?: string } };
    return {
      content: (data.message?.content ?? '').trim(),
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

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: options?.signal,
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          options: {
            temperature: options?.temperature ?? 0.7,
            num_predict: options?.maxTokens ?? 512,
          },
        }),
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw error;
      }
      throw new LlmUnavailableError(
        `Failed to connect to Ollama at ${this.baseUrl}: ${error instanceof Error ? error.message : String(error)}`,
        `Start Ollama with "ollama serve" and ensure model "${model}" is pulled.`
      );
    }

    if (!response.ok || !response.body) {
      const bodyText = await response.text().catch(() => '');
      throw new LlmUnavailableError(
        `Ollama stream error (${response.status}): ${bodyText}`,
        `Check that model "${model}" is installed: ollama pull ${model}`
      );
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
          if (!trimmed) continue;
          const parsed = JSON.parse(trimmed) as {
            message?: { content?: string };
            done?: boolean;
          };
          const delta = parsed.message?.content ?? '';
          if (delta) {
            fullContent += delta;
            yield { delta, done: Boolean(parsed.done) };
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
