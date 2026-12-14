import type { AssistantId, VoiceConfiguration } from '@vision/shared-types';
import {
  type SttAdapter,
  type SttResult,
  type TtsAdapter,
  type TtsResult,
  type VadAdapter,
  type VadResult,
  type VoiceServiceHealth,
  VoiceServiceUnavailableError,
} from './types.js';

export class HttpVoiceClient implements SttAdapter, TtsAdapter, VadAdapter {
  readonly providerName = 'python-voice-service';
  private readonly baseUrl: string;

  constructor(baseUrl: string = 'http://127.0.0.1:3928') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async healthCheck(): Promise<VoiceServiceHealth> {
    try {
      const res = await fetch(`${this.baseUrl}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) {
        return {
          available: false,
          stt: { provider: 'faster-whisper', ready: false, detail: `HTTP ${res.status}` },
          tts: { provider: 'piper', ready: false, detail: `HTTP ${res.status}` },
          vad: { provider: 'silero', ready: false, detail: `HTTP ${res.status}` },
        };
      }
      return (await res.json()) as VoiceServiceHealth;
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Voice service unreachable';
      return {
        available: false,
        stt: { provider: 'faster-whisper', ready: false, detail },
        tts: { provider: 'piper', ready: false, detail },
        vad: { provider: 'silero', ready: false, detail },
      };
    }
  }

  async transcribe(audioWavOrPcm: Buffer, sampleRate = 16000, signal?: AbortSignal): Promise<SttResult> {
    const start = Date.now();
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/stt?sample_rate=${sampleRate}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: new Uint8Array(audioWavOrPcm),
        signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new VoiceServiceUnavailableError(
        `Voice STT service unreachable at ${this.baseUrl}`,
        'Start the voice service: cd services/voice && .venv\\Scripts\\python -m uvicorn main:app --host 127.0.0.1 --port 3928'
      );
    }

    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      throw new VoiceServiceUnavailableError(`STT failed (${res.status}): ${msg}`);
    }

    const data = (await res.json()) as { text: string; language?: string; confidence?: number };
    return {
      text: data.text ?? '',
      language: data.language,
      confidence: data.confidence,
      durationMs: Date.now() - start,
    };
  }

  async synthesize(
    text: string,
    voice: VoiceConfiguration,
    signal?: AbortSignal,
    assistantId?: AssistantId,
    requestId?: string
  ): Promise<TtsResult> {
    // Pass raw text so services/voice applies engine-specific SSML/text pronunciation exactly once
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voice_id: voice.voiceId,
          rate: voice.rate,
          pitch: voice.pitch,
          volume: voice.volume,
          provider_preference: voice.providerPreference ?? 'piper',
          assistant_id: assistantId,
          request_id: requestId,
        }),
        signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new VoiceServiceUnavailableError(
        `Voice TTS service unreachable at ${this.baseUrl}`,
        'Start the Python voice service on port 3928.'
      );
    }

    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      throw new VoiceServiceUnavailableError(`TTS failed (${res.status}): ${msg}`);
    }

    const arrayBuf = await res.arrayBuffer();
    return {
      audioBuffer: Buffer.from(arrayBuf),
      mimeType: res.headers.get('content-type') ?? 'audio/wav',
      provider: res.headers.get('x-tts-provider') ?? 'piper',
      voiceUsed: res.headers.get('x-tts-voice') ?? undefined,
      voiceIdUsed: res.headers.get('x-tts-voice-id') ?? undefined,
      fallbackUsed: res.headers.get('x-tts-fallback') === 'true',
    };
  }

  async detect(pcm16Frame: Buffer, sampleRate = 16000, signal?: AbortSignal): Promise<VadResult> {
    const res = await fetch(`${this.baseUrl}/vad?sample_rate=${sampleRate}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(pcm16Frame),
      signal,
    });
    if (!res.ok) {
      throw new VoiceServiceUnavailableError(`VAD failed (${res.status})`);
    }
    return (await res.json()) as VadResult;
  }
}
