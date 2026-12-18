import {
  type LlmAdapter,
  type LlmGenerateOptions,
  type LlmHealthStatus,
  type LlmMessage,
  type LlmResult,
  type LlmStreamChunk,
  LlmUnavailableError,
} from './types.js';

/**
 * Adapter for Karna's VISION brains service (services/brains).
 *
 * The brains router speaks OpenAI-compatible /v1/chat/completions on
 * localhost and routes each assistant to its own local engine based on
 * the assistant name in the system prompt:
 *   J.A.R.V.I.S. -> Qwen coder, F.R.I.D.A.Y. -> Gemma 3,
 *   E.D.I.T.H. -> Phi-4-mini / Mistral, W.A.L.L-E. -> Llama 3.2 / SmolLM3,
 *   V.I.S.I.O.N. -> Qwen 7B / DeepSeek-R1.
 * No API keys, no internet: everything runs on Karna's machine.
 */
export interface VisionBrainsAdapterConfig {
  baseUrl: string;
  defaultModel?: string;
}

const BRAIN_MODELS = [
  'vision-brains',
  'jarvis',
  'friday',
  'edith',
  'wall-e',
  'vision',
];

export class VisionBrainsAdapter implements LlmAdapter {
  readonly providerName = 'vision-brains';
  readonly defaultModel: string;
  private readonly baseUrl: string;

  constructor(config: VisionBrainsAdapterConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.defaultModel = config.defaultModel || 'vision-brains';
  }

  async healthCheck(): Promise<LlmHealthStatus> {
    try {
      const response = await fetch(`${this.baseUrl}/`, {
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) {
        return {
          available: false,
          provider: this.providerName,
          model: this.defaultModel,
          error: `VISION brains returned HTTP ${response.status}`,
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
        error: error instanceof Error ? error.message : 'Unable to reach VISION brains',
      };
    }
  }

  async listModels(): Promise<string[]> {
    return [...BRAIN_MODELS];
  }

  async chat(messages: LlmMessage[], options?: LlmGenerateOptions): Promise<LlmResult> {
    const start = Date.now();
    const model = options?.model ?? this.defaultModel;

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: options?.signal,
        body: JSON.stringify({
          model,
          messages,
          temperature: options?.temperature ?? 0.7,
          max_tokens: options?.maxTokens ?? 512,
          stream: false,
        }),
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw error;
      }
      throw new LlmUnavailableError(
        `Failed to connect to VISION brains at ${this.baseUrl}: ${error instanceof Error ? error.message : String(error)}`,
        'Start the brains service: python services/brains/serve_brains.py (engines live in services/brains/models/).'
      );
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new LlmUnavailableError(
        `VISION brains error (${response.status}): ${text}`,
        'Check that the engine .gguf files are present in services/brains/models/.'
      );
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
    // The brains router does not stream yet; deliver the complete reply
    // as a single chunk so callers using streaming keep working.
    const result = await this.chat(messages, options);
    if (result.content) {
      yield { delta: result.content, done: true };
    }
    return result;
  }
}
