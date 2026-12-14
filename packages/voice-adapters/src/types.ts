import type { AssistantId, AssistantState, VoiceConfiguration } from '@vision/shared-types';

export interface SttResult {
  text: string;
  language?: string;
  confidence?: number;
  durationMs: number;
}

export interface VadResult {
  speech: boolean;
  probability: number;
}

export interface TtsResult {
  audioBuffer: Buffer;
  mimeType: string;
  provider: string;
  voiceUsed?: string;
  voiceIdUsed?: string;
  fallbackUsed?: boolean;
}

export interface VoiceServiceHealth {
  available: boolean;
  stt: { provider: string; ready: boolean; detail?: string };
  tts: { provider: string; ready: boolean; detail?: string };
  vad: { provider: string; ready: boolean; detail?: string };
}

export interface SttAdapter {
  readonly providerName: string;
  transcribe(audioWavOrPcm: Buffer, sampleRate?: number, signal?: AbortSignal): Promise<SttResult>;
}

export interface TtsAdapter {
  readonly providerName: string;
  synthesize(
    text: string,
    voice: VoiceConfiguration,
    signal?: AbortSignal,
    assistantId?: AssistantId,
    requestId?: string
  ): Promise<TtsResult>;
}

export interface VadAdapter {
  readonly providerName: string;
  detect(pcm16Frame: Buffer, sampleRate?: number, signal?: AbortSignal): Promise<VadResult>;
}

export class VoiceServiceUnavailableError extends Error {
  constructor(message: string, public readonly setupHint?: string) {
    super(message);
    this.name = 'VoiceServiceUnavailableError';
  }
}

export interface VoiceTurnContext {
  requestId: string;
  abortController: AbortController;
  state: AssistantState;
}
